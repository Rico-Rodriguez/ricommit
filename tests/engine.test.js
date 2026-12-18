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
