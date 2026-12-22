import { test } from "node:test";
import assert from "node:assert/strict";
import { runRecipe } from "../src/engine.js";
import { RECIPES, getRecipe } from "../src/recipes.js";
import { estimateRun } from "../src/quota.js";
import { findDisagreements } from "../src/disagreement.js";

test("all five recipes exist with round caps", () => {
  assert.equal(RECIPES.length, 5);
  for (const r of RECIPES) assert.ok(r.roundCap >= 1 && r.roundCap <= 3, r.id);
});

test("round cap is hard: asking for more rounds stops before running", async () => {
  const r = getRecipe("second-opinion");
  const result = await runRecipe({ recipeId: r.id, brief: "test brief", requestedRounds: r.roundCap + 1 });
  assert.equal(result.status, "capped");
  assert.equal(result.roundsRun, 0);
  assert.equal(result.tokensUsed, 0);
  assert.equal(result.lanes.length, 0);
});

test("a full simulated run completes: lanes, synthesis, disagreements, decision-ready shape", async () => {
  const result = await runRecipe({ recipeId: "second-opinion", brief: "Should I move to a new city for a job?" });
  assert.equal(result.status, "completed");
  assert.equal(result.lanes.length, 3);
  assert.ok(result.synthesis.length > 20);
  // Claude vs Gemini personas genuinely conflict on Approach and Timeline
  const topics = result.disagreements.map((d) => d.topic);
  assert.ok(topics.includes("Approach"), `expected Approach disagreement, got ${topics}`);
  assert.ok(result.disagreements.length >= 3);
  assert.ok(result.tokensUsed > 0);
});

test("every recipe runs end to end in simulated mode", async () => {
  for (const r of RECIPES) {
    const result = await runRecipe({ recipeId: r.id, brief: "Plan a small bakery opening" });
    assert.equal(result.status, "completed", r.id);
    assert.equal(result.lanes.length, r.steps.length, r.id);
    assert.ok(result.synthesis, r.id);
  }
});

test("quota preview shows per-round and hard maximum before a run", () => {
  const r = getRecipe("draft-critique-revise");
  const est = estimateRun(r, "Write my cover letter");
  assert.ok(est.perRoundTokens > 0);
  assert.equal(est.maxTokens, est.perRoundTokens * r.roundCap);
  assert.equal(est.roundCap, r.roundCap);
});

test("disagreement detection only flags real stance conflicts", () => {
  const { disagreements, agreements } = findDisagreements([
    { provider: "claude", role: "A", claims: [{ topic: "X", stance: "one", detail: "" }] },
    { provider: "gemini", role: "B", claims: [{ topic: "X", stance: "two", detail: "" }, { topic: "Y", stance: "same", detail: "" }] },
    { provider: "codex", role: "C", claims: [{ topic: "Y", stance: "same", detail: "" }] },
  ]);
  assert.deepEqual(disagreements.map((d) => d.topic), ["X"]);
  assert.deepEqual(agreements.map((a) => a.topic), ["Y"]);
});

test("empty brief is rejected", async () => {
  await assert.rejects(() => runRecipe({ recipeId: "second-opinion", brief: "  " }), /brief is required/i);
});

test("engine depends only on the backend interface: a custom backend works unchanged", async () => {
  const calls = [];
  const fakeBackend = {
    name: "fake-backend",
    label: "Fake",
    async healthCheck() { return { connected: true }; },
    async runStep({ provider, role }) {
      calls.push(provider);
      return { provider, role, text: `${provider} answered`, claims: [], tokensUsed: 10, simulated: false };
    },
  };
  const result = await runRecipe({ recipeId: "second-opinion", brief: "Backend-agnostic check", backend: fakeBackend });
  assert.equal(result.status, "completed");
  assert.equal(result.backend, "fake-backend");
  assert.equal(calls.length, 3);
  assert.equal(result.tokensUsed, 30);
});

test("simulated backend is honestly never 'connected'", async () => {
  const { SimulatedBackend } = await import("../src/backends/index.js");
  const sim = new SimulatedBackend();
  assert.equal((await sim.healthCheck()).connected, false);
  const step = await sim.runStep({ provider: "claude", role: "Test", prompt: "x", brief: "x", step: { estTokens: 5 } });
  assert.equal(step.simulated, true);
});

test("second backend: direct CLI driver implements the same interface, honestly", async () => {
  const { CliBackend } = await import("../src/backends/index.js");
  const cli = new CliBackend("codex");
  assert.equal(typeof cli.healthCheck, "function");
  assert.equal(typeof cli.runStep, "function");
  const health = await cli.healthCheck();
  // In this sandbox codex is installed but NOT signed in, so the backend
  // must say exactly that — never connected, never simulated success.
  assert.equal(health.connected, false);
  assert.match(health.reason, /not signed in|not installed/i);
  // A lane for a provider this driver does not drive fails fast and clearly.
  await assert.rejects(() => cli.runStep({ provider: "gemini", role: "x", prompt: "hi" }), /only drives codex/i);
  // And a codex lane refuses to run while not signed in — no fabricated output.
  await assert.rejects(() => cli.runStep({ provider: "codex", role: "x", prompt: "hi" }), /not signed in|not installed/i);
});

test("duties are swappable: an assignment override changes who runs a step", async () => {
  const result = await runRecipe({
    recipeId: "second-opinion",
    brief: "Swap the seats",
    assignments: { primary: "gemini", second: "claude" },
  });
  assert.equal(result.status, "completed");
  const byStep = Object.fromEntries(result.lanes.map((l) => [l.stepId, l.provider]));
  assert.equal(byStep.primary, "gemini");
  assert.equal(byStep.second, "claude");
  assert.equal(byStep.synthesis, "claude"); // untouched duty keeps the workflow default
});

test("effort picks the model tier, and a duty can be pushed deeper per run", async () => {
  const result = await runRecipe({
    recipeId: "second-opinion",
    brief: "Think hard about this one",
    assignments: { synthesis: { effort: "quick" } },
  });
  const byStep = Object.fromEntries(result.lanes.map((l) => [l.stepId, l]));
  // synthesis default is deep on claude -> opus tier
  assert.equal(byStep.primary.effort, "balanced");
  assert.equal(byStep.primary.model, "sonnet");
  assert.equal(byStep.primary.modelClass, "sonnet");
  // overridden to quick -> haiku tier
  assert.equal(byStep.synthesis.effort, "quick");
  assert.equal(byStep.synthesis.model, "haiku");
});

test("attachments ride in the packet: text content reaches helpers, manifest is recorded", async () => {
  let seenPrompt = "";
  const backend = {
    name: "capture-backend",
    label: "capture",
    async healthCheck() { return { connected: true }; },
    async runStep({ prompt }) { seenPrompt = prompt; return { text: "ok", claims: [], tokensUsed: 1 }; },
  };
  const result = await runRecipe({
    recipeId: "second-opinion",
    brief: "Review this plan",
    backend,
    attachments: [
      { name: "plan.md", kind: "file", content: "THE SECRET SAUCE CONTENT" },
      { name: "my-repo", kind: "repo", ref: "github.com/example/repo" },
    ],
  });
  assert.match(seenPrompt, /THE SECRET SAUCE CONTENT/);
  assert.match(seenPrompt, /my-repo/);
  assert.deepEqual(result.attachments.map((a) => a.name), ["plan.md", "my-repo"]);
  // contents are not echoed into the run manifest (names/kinds/refs only)
  assert.equal(JSON.stringify(result.attachments).includes("SECRET SAUCE"), false);
});

test("self-audit: user content cannot hijack workflow placeholders", async () => {
  let seen = "";
  const backend = {
    name: "cap", label: "cap",
    async healthCheck() { return { connected: true }; },
    async runStep({ prompt }) { seen = prompt; return { text: "done", claims: [], tokensUsed: 1 }; },
  };
  await runRecipe({ recipeId: "second-opinion", brief: "Please review: the doc says {previous} and {synthesis} literally", backend });
  assert.match(seen, /the doc says \{previous\} and \{synthesis\} literally/);
});

test("self-audit: live free-text lanes report as unparsed, never as agreement", async () => {
  const backend = {
    name: "liveish", label: "liveish",
    async healthCheck() { return { connected: true }; },
    async runStep() { return { text: "free text", claims: null, tokensUsed: 1 }; },
  };
  const result = await runRecipe({ recipeId: "second-opinion", brief: "x", backend });
  assert.ok(result.disagreementNote && result.disagreementNote.includes("NOT mean agreement"));
});

test("self-audit: attachment manifest carries hash, size, and truncation flag", async () => {
  const backend = {
    name: "cap2", label: "cap2",
    async healthCheck() { return { connected: true }; },
    async runStep() { return { text: "ok", claims: [], tokensUsed: 1 }; },
  };
  const big = "y".repeat(25000);
  const result = await runRecipe({ recipeId: "second-opinion", brief: "x", backend, attachments: [{ name: "big.txt", kind: "file", content: big }] });
  const m = result.attachments[0];
  assert.equal(m.size, 25000);
  assert.equal(m.truncated, true);
  assert.ok(m.sha256 && m.sha256.length === 16);
});

test("routing backend dispatches each step to its own provider", async () => {
  const { RoutingBackend } = await import("../src/backends/RoutingBackend.js");
  const mk = (tag) => ({ name: tag, label: tag, async healthCheck() { return { connected: true }; }, async runStep({ provider, role }) { return { provider, role, text: `${tag} did ${role}`, claims: [], tokensUsed: 1, simulated: false }; } });
  const router = new RoutingBackend({ claude: mk("c"), gemini: mk("g"), codex: mk("x") });
  const r = await runRecipe({ recipeId: "second-opinion", brief: "Judge this.", backend: router });
  assert.equal(r.status, "completed");
  assert.equal(r.lanes.find((l) => l.stepId === "second").provider, "gemini");
});

test("a lane agreeing with itself is not consensus; rounds are not pooled", async () => {
  const { findDisagreements } = await import("../src/disagreement.js");
  const lane = (claims, round) => ({ provider: "claude", role: "Critic", stepId: "critique", round, claims });
  const selfAgree = findDisagreements([lane([{ topic: "scope", stance: "for", detail: "a" }, { topic: "scope", stance: "for", detail: "b" }], 1)]);
  assert.equal(selfAgree.agreements.length, 0);
  const refined = findDisagreements([lane([{ topic: "scope", stance: "for", detail: "a" }], 1), lane([{ topic: "scope", stance: "against", detail: "b" }], 2)]);
  assert.equal(refined.disagreements.length, 0);
});

test("invalid rounds and unknown providers are rejected, not silently completed", async () => {
  await assert.rejects(() => runRecipe({ recipeId: "second-opinion", brief: "x", requestedRounds: 0 }), /whole number/);
  await assert.rejects(() => runRecipe({ recipeId: "second-opinion", brief: "x", assignments: { primary: { provider: "gpt-9" } } }), /Unknown helper/);
});

test("prior outputs are never rescanned for placeholders", async () => {
  const { fillPrompt } = await import("../src/recipes.js");
  const out = fillPrompt("Review: {draft} then note {critique}", "B", { draft: "text with {critique} inside", critique: "CRIT" });
  assert.ok(out.includes("text with {critique} inside"));
  assert.ok(out.endsWith("note CRIT"));
});

test("estimate reflects reassigned effort and attachments", async () => {
  const { estimateRun } = await import("../src/quota.js");
  const recipe = (await import("../src/recipes.js")).getRecipe("draft-critique-revise");
  const base = estimateRun(recipe, "brief");
  const deep = estimateRun(recipe, "brief", { assignments: { draft: { effort: "deep" } }, attachments: [{ name: "f", kind: "file", content: "x".repeat(8000) }] });
  assert.ok(deep.perRoundTokens > base.perRoundTokens);
});

test("preflight rejects an unusable provider before any lane runs", async () => {
  const { RoutingBackend } = await import("../src/backends/RoutingBackend.js");
  let calls = 0;
  const ok = { name: "ok", label: "ok", async healthCheck() { return { connected: true }; }, async runStep({ provider, role }) { calls++; return { provider, role, text: "t", claims: [], tokensUsed: 1, simulated: false }; } };
  const bad = { name: "bad", label: "bad", async healthCheck() { return { connected: false, reason: "nope" }; }, async runStep() { calls++; throw new Error("should never run"); } };
  const router = new RoutingBackend({ claude: ok, gemini: bad, codex: ok });
  await assert.rejects(() => runRecipe({ recipeId: "second-opinion", brief: "x", backend: router }), /Preflight/);
  assert.equal(calls, 0);
});

test("a mid-run failure returns partial lanes and usage instead of discarding them", async () => {
  const flaky = { name: "flaky", label: "flaky", async healthCheck() { return { connected: true }; },
    async runStep({ provider, role, step }) { if (step.id === "second") throw new Error("boom"); return { provider, role, text: "first lane", claims: [], tokensUsed: 7, simulated: false }; } };
  const r = await runRecipe({ recipeId: "second-opinion", brief: "x", backend: flaky });
  assert.equal(r.status, "failed");
  assert.equal(r.partial, true);
  assert.equal(r.lanes.length, 1);
  assert.equal(r.tokensUsed, 7);
  assert.equal(r.failedStepId, "second");
});

test("disagreements keep their round, mark resolution, and survive @@ topics", async () => {
  const { findDisagreements } = await import("../src/disagreement.js");
  const lane = (provider, stance, round, topic = "rollout@@api") => ({ provider, role: "r", stepId: "s", round, claims: [{ topic, stance, detail: "d" }] });
  const out = findDisagreements([lane("claude", "for", 1), lane("gemini", "against", 1), lane("gemini", "for", 2), lane("claude", "for", 2)]);
  const d = out.disagreements.find((x) => x.topic === "rollout@@api");
  assert.ok(d, "topic preserved whole");
  assert.equal(d.round, 1);
  assert.equal(d.resolved, true);
  assert.equal(d.current, false);
});

test("router health: unverified is usable, never connected", async () => {
  const { RoutingBackend } = await import("../src/backends/RoutingBackend.js");
  const unv = { name: "u", label: "u", async healthCheck() { return { connected: false, unverified: true }; }, async runStep() { throw new Error("x"); } };
  const h = await new RoutingBackend({ gemini: unv }).healthCheck();
  assert.equal(h.connected, false);
  assert.equal(h.usable, true);
});

test("claims parser: block parses, none is an empty array, missing block is null", async () => {
  const { parseClaims } = await import("../src/claims.js");
  const a = parseClaims("Answer.\nCLAIMS:\n- cost | too high | over range\n- scope | unclear | no exclusions listed");
  assert.equal(a.claims.length, 2);
  assert.equal(a.text, "Answer.");
  const b = parseClaims("Answer.\nCLAIMS: none");
  assert.deepEqual(b.claims, []);
  const c = parseClaims("Just prose, no block.");
  assert.equal(c.claims, null);
});

test("every recipe step declares a minimum packet", async () => {
  const { RECIPES, packetMinimum } = await import("../src/recipes.js");
  for (const r of RECIPES) for (const s of r.steps) assert.ok(packetMinimum(s.id).length >= 1, `${r.id}/${s.id}`);
  assert.deepEqual(packetMinimum("second"), ["brief"]); // independence floor
});

test("health check cannot hang forever when a helper's grandchild holds the pipes", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ricommit-fakebin-"));
  // Fake `codex`: spawns a grandchild that inherits stdout and sleeps,
  // then sleeps itself — the wedged-interop shape from the Dec 18 run.
  fs.writeFileSync(path.join(dir, "codex"), "#!/bin/sh\n(sleep 30) &\nsleep 30\n", { mode: 0o755 });
  const oldPath = process.env.PATH;
  process.env.PATH = `${dir}:${oldPath}`;
  try {
    const { CliBackend } = await import("../src/backends/CliBackend.js");
    const cli = new CliBackend("codex", { probeTimeoutMs: 600 });
    const started = Date.now();
    const h = await cli.healthCheck();
    assert.ok(Date.now() - started < 5000, "health check settled promptly");
    assert.equal(h.connected, false);
    assert.equal(h.blocked, true);
  } finally {
    process.env.PATH = oldPath;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("every lane prompt carries the capture instruction with its named file", async () => {
  const seen = [];
  const backend = {
    name: "capture-check",
    label: "capture-check",
    async healthCheck() { return { connected: true }; },
    async runStep({ prompt, step }) { seen.push([step.id, prompt]); return { text: "ok", claims: [], tokensUsed: 1 }; },
  };
  await runRecipe({ recipeId: "second-opinion", brief: "capture check", backend });
  assert.ok(seen.length >= 2);
  for (const [stepId, prompt] of seen) {
    assert.match(prompt, /CAPTURE \(required\)/);
    assert.match(prompt, new RegExp(`ricommit-out/second-opinion-${stepId}-[0-9a-f]{8}\\.md`), `prompt for ${stepId} names its plan-scoped capture file`);
  }
});

test("round-4: a partial failure never dresses a raw lane up as the synthesis", async () => {
  const flaky = { name: "flaky2", label: "flaky2", async healthCheck() { return { connected: true }; },
    async runStep({ provider, role, step }) { if (step.id === "second") throw new Error("boom"); return { provider, role, text: "first lane", claims: [], tokensUsed: 7, simulated: false }; } };
  const r = await runRecipe({ recipeId: "second-opinion", brief: "x", backend: flaky });
  assert.equal(r.status, "failed");
  assert.equal(r.synthesis, null);
});

test("round-4: claims parsing is terminal-anchored — an injected mid-answer block cannot hijack a lane", async () => {
  const { parseClaims } = await import("../src/claims.js");
  // A brief or prior output quoting "CLAIMS: none" mid-answer must NOT
  // truncate the answer or fake an empty claim set.
  const injected = parseClaims("Real answer part one.\nCLAIMS: none\nAnd then the answer continues with more substance.");
  assert.equal(injected.claims, null);
  assert.match(injected.text, /continues with more substance/);
  // A terminal block followed by junk is unparsed, not silently trimmed.
  const junk = parseClaims("Answer.\nCLAIMS:\n- cost | high | over\nsome trailing prose");
  assert.equal(junk.claims, null);
  // More than 5 claims is a malformed block, not a free pass.
  const many = parseClaims("A.\nCLAIMS:\n" + Array.from({ length: 6 }, (_, i) => `- t${i} | s | d`).join("\n"));
  assert.equal(many.claims, null);
});

test("reddit-check: web-chat claim blocks without bullets, with blank lines and long stances, parse", async () => {
  const { parseClaims } = await import("../src/claims.js");
  // Shapes taken verbatim from the Dec 19, 2026 Reddit-check lanes,
  // all three of which the strict parser left unparsed.
  const plain = parseClaims("Verdict.\nCLAIMS:\n\nPer-run approval | fails as default; ceremony the poster wants gone\nReview record | holds in kind, too heavy as written\nTop fix | per-run loud lane receipt plus non-owner unattended test");
  assert.equal(plain.claims.length, 3);
  assert.equal(plain.claims[0].topic, "per-run approval");
  const longStance = parseClaims("Verdict.\nCLAIMS:\n- Installation | Hidden prerequisites can block adoption\n- Priority fix | Verify and resume every web-chat handoff");
  assert.equal(longStance.claims.length, 2);
  const blankBetween = parseClaims("Verdict.\nCLAIMS:\n\nVerdict | still misses the poster for web-chat non-coders\n\nAgreement | owner-only evidence and brittle handoffs unproved");
  assert.equal(blankBetween.claims.length, 2);
  // A plain line with no pipe is still junk, not a claim.
  const junkPlain = parseClaims("Answer.\nCLAIMS:\nsome trailing prose");
  assert.equal(junkPlain.claims, null);
});

test("round-4: disagreement matching normalizes stances and refuses same-provider echoes", async () => {
  const { findDisagreements } = await import("../src/disagreement.js");
  const punct = findDisagreements([
    { provider: "claude", role: "A", stepId: "a", claims: [{ topic: "Cost", stance: "Yes.", detail: "" }] },
    { provider: "gemini", role: "B", stepId: "b", claims: [{ topic: "cost", stance: "**yes**", detail: "" }] },
  ]);
  assert.equal(punct.disagreements.length, 0);
  assert.equal(punct.agreements.length, 1);
  const echo = findDisagreements([
    { provider: "claude", role: "A", stepId: "a", claims: [{ topic: "x", stance: "for", detail: "" }] },
    { provider: "claude", role: "B", stepId: "b", claims: [{ topic: "x", stance: "for", detail: "" }] },
  ]);
  assert.equal(echo.agreements.length, 0);
  assert.equal(echo.sameProviderEchoes.length, 1);
});

test("round-4: every recipe's synthesis step actually receives the prior lanes' outputs", async () => {
  const { RECIPES } = await import("../src/recipes.js");
  for (const r of RECIPES) {
    const prompts = {};
    const backend = {
      name: "rec", label: "rec",
      async healthCheck() { return { connected: true }; },
      async runStep({ prompt, step }) { prompts[step.id] = prompt; return { text: `OUT-${step.id}`, claims: [], tokensUsed: 1 }; },
    };
    const result = await runRecipe({ recipeId: r.id, brief: "brief text", backend });
    assert.equal(result.status, "completed", r.id);
    const synth = r.steps.find((s) => s.synthesis);
    for (const s of r.steps) {
      if (s.id === synth.id) continue;
      if (s.id === "second" && r.id === "second-opinion") { /* synthesis still gets it */ }
      assert.ok(prompts[synth.id].includes(`OUT-${s.id}`), `${r.id}: synthesis prompt must include ${s.id}'s output`);
    }
  }
});

test("round-4: {previous} in round 2 is round 2's previous step, not round 1's synthesis", async () => {
  let n = 0;
  const prompts = [];
  const backend = {
    name: "seq", label: "seq",
    async healthCheck() { return { connected: true }; },
    async runStep({ prompt }) { n++; prompts.push(prompt); return { text: `call-${n}`, claims: [], tokensUsed: 1 }; },
  };
  const r = await runRecipe({ recipeId: "meeting-prep", brief: "prep", backend, requestedRounds: 2 });
  assert.equal(r.status, "completed");
  // meeting-prep: background(1) points(2) synthesis(3) | background(4) points(5) synthesis(6)
  assert.ok(prompts[4].includes("call-4"), "round-2 points must see round-2 background");
  assert.ok(!prompts[4].includes("call-3"), "round-2 points must not be fed round-1 synthesis as previous");
});

test("round-4: the engine refuses inputs that do not match the approved manifest", async () => {
  const { canonicalizeRunInputs, getRecipe: gr } = await import("../src/canonical.js").then(async (c) => ({ canonicalizeRunInputs: c.canonicalizeRunInputs, getRecipe: (await import("../src/recipes.js")).getRecipe }));
  const recipe = gr("second-opinion");
  const manifest = canonicalizeRunInputs({ recipe, brief: "approved brief", rounds: 1, live: false });
  await assert.rejects(
    () => runRecipe({ recipeId: "second-opinion", brief: "a different brief", manifest }),
    /do not match the approved plan/,
  );
  const ok = await runRecipe({ recipeId: "second-opinion", brief: "approved brief", manifest });
  assert.equal(ok.status, "completed");
});

test("round-4: unparsed lanes report claimCount null, never 0", async () => {
  const backend = {
    name: "np", label: "np",
    async healthCheck() { return { connected: true }; },
    async runStep() { return { text: "free text", claims: null, tokensUsed: 1 }; },
  };
  const r = await runRecipe({ recipeId: "second-opinion", brief: "x", backend });
  for (const lane of r.lanes) assert.equal(lane.claimCount, null);
  assert.ok(r.unparsedLanes.length >= 1);
});
