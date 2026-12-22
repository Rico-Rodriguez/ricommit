import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { buildPlan } from "../src/plan.js";

const run = promisify(execFile);

// Fresh "connected" records for every derived program door, per
// provider — the round-4 gate requires one for EVERY lane, declared
// surface or not.
function verifiedDoors(live) {
  const now = new Date().toISOString();
  if (!live) {
    return ["claude", "gemini", "codex"].map((provider) => ({
      surface: "demo mode (simulated — no real helper runs)", provider, state: "connected", at: now,
    }));
  }
  return [
    { surface: "the Claude program on this computer", provider: "claude", state: "connected", at: now },
    { surface: "the Gemini program on this computer", provider: "gemini", state: "connected", at: now },
    { surface: "the Codex program on this computer", provider: "codex", state: "connected", at: now },
  ];
}
const rec = (surface, provider) => ({ surface, provider, state: "connected", at: new Date().toISOString() });

test("plan resolves defaults and assignment overrides, with doors in plain words", () => {
  const p = buildPlan({
    recipeId: "second-opinion",
    brief: "Should I refinance?",
    assignments: { second: { provider: "codex", effort: "deep" } },
    rounds: 1,
    live: true,
    verifications: verifiedDoors(true),
  });
  assert.equal(p.recipeName, "Second Opinion");
  assert.equal(p.roundCap, 2);
  const second = p.lanes.find((l) => l.stepId === "second");
  assert.equal(second.provider, "codex");
  assert.equal(second.effort, "deep");
  assert.match(second.door, /Codex program on this computer/);
  assert.ok(p.lines.some((l) => /Nothing runs until you say yes/.test(l)));
  assert.ok(p.estimatedTokens > 0);
});

test("declared surfaces are shown in the plan and bound into the plan id", () => {
  const base = buildPlan({ recipeId: "red-team", brief: "x", live: false, verifications: verifiedDoors(false) });
  const declared = buildPlan({
    recipeId: "red-team", brief: "x", live: false,
    surfaces: { "attack-a": "web chat — Gemini in the user's browser" },
    verifications: [...verifiedDoors(false), rec("web chat — Gemini in the user's browser", "gemini")],
  });
  assert.equal(declared.lanes.find((l) => l.stepId === "attack-a").door, "web chat — Gemini in the user's browser");
  assert.notEqual(base.planId, declared.planId);
});

test("plan id is stable for the same plan and changes when the plan changes", () => {
  const v = verifiedDoors(true);
  const a = buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: v });
  const b = buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: v });
  const c = buildPlan({ recipeId: "second-opinion", brief: "y", live: true, verifications: v });
  const d = buildPlan({ recipeId: "second-opinion", brief: "x", live: true, assignments: { second: { provider: "codex" } }, verifications: v });
  assert.equal(a.planId, b.planId);
  assert.notEqual(a.planId, c.planId);
  assert.notEqual(a.planId, d.planId);
});

test("attachments are bound into the plan id (round-4: they used to bypass approval entirely)", () => {
  const v = verifiedDoors(true);
  const plain = buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: v });
  const withAtt = buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: v, attachments: [{ name: "notes.txt", kind: "file", content: "hello" }] });
  assert.notEqual(plain.planId, withAtt.planId);
  assert.equal(withAtt.attachments.length, 1);
  assert.ok(withAtt.attachments[0].sha256);
  assert.ok(withAtt.lines.some((l) => /Attachments the helpers will see/.test(l)));
});

test("string assignments mean the same thing to the plan as to the engine (round-4 divergence fix)", () => {
  const p = buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: verifiedDoors(true), assignments: { primary: "codex" } });
  assert.equal(p.lanes.find((l) => l.stepId === "primary").provider, "codex");
});

test("invalid effort, unknown steps, and out-of-range rounds cannot be planned", () => {
  const v = verifiedDoors(true);
  assert.throws(() => buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: v, assignments: { primary: { effort: "turbo" } } }), /Unknown effort/);
  assert.throws(() => buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: v, assignments: { nope: { provider: "codex" } } }), /Unknown step/);
  assert.throws(() => buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: v, surfaces: { nope: "somewhere" } }), /Unknown step/);
  assert.throws(() => buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: v, rounds: 0 }), /whole number between 1 and 2/);
  assert.throws(() => buildPlan({ recipeId: "second-opinion", brief: "x", live: true, verifications: v, rounds: 99 }), /whole number between 1 and 2/);
});

test("CLI gate: no approval token, no run; approve issues a single-use token; replay is refused", async () => {
  const env = {
    ...process.env,
    RICOMMIT_DECISIONS_FILE: "/tmp/ricommit-plan-test-decisions.json",
    RICOMMIT_APPROVALS_FILE: "/tmp/ricommit-plan-test-approvals.json",
  };
  const refused = await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test", "--demo"], { cwd: process.cwd(), env })
    .then(() => null, (e) => JSON.parse(e.stdout));
  assert.equal(refused.status, "approval_required");
  assert.ok(refused.plan.planId);

  const planned = JSON.parse((await run("node", ["bin/ricommit.mjs", "plan", "second-opinion", "--brief", "gate test", "--demo"], { cwd: process.cwd(), env })).stdout);
  assert.equal(planned.plan.planId, refused.plan.planId);

  // The plan id itself is NOT an approval anymore.
  const selfApproved = await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test", "--demo", "--approval", planned.plan.planId], { cwd: process.cwd(), env })
    .then(() => null, (e) => JSON.parse(e.stdout));
  assert.equal(selfApproved.status, "approval_required");

  const approved = JSON.parse((await run("node", ["bin/ricommit.mjs", "approve", planned.plan.planId, "--consent", "yes, run it"], { cwd: process.cwd(), env })).stdout);
  assert.ok(approved.approvalToken);

  const done = JSON.parse((await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test", "--demo", "--approval", approved.approvalToken], { cwd: process.cwd(), env })).stdout);
  assert.equal(done.status, "completed");
  assert.equal(done.plan.planId, planned.plan.planId);
  assert.equal(done.consent, "yes, run it");
  assert.ok(done.decisionId);

  // Single-use: the same token cannot run anything twice.
  const replay = await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test", "--demo", "--approval", approved.approvalToken], { cwd: process.cwd(), env })
    .then(() => null, (e) => JSON.parse(e.stdout));
  assert.equal(replay.status, "approval_required");
  assert.match(replay.error, /already used/);
});

test("every lane carries its capture file, named in the plan lines", () => {
  const p = buildPlan({ recipeId: "red-team", brief: "x", live: true, verifications: verifiedDoors(true) });
  for (const lane of p.lanes) {
    // Capture files are scoped to the plan id (Astra fix, Dec 21, 2026).
    assert.equal(lane.capture, `ricommit-out/red-team-${lane.stepId}-${p.planId.slice(0, 8)}.md`);
    assert.ok(p.lines.some((l) => l.includes(lane.capture)), `plan lines name ${lane.capture}`);
  }
  assert.equal(p.hasMidRunInput, false);
});

test("a mid-run-input surface is flagged, warned about, and bound into the plan id", () => {
  const plain = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": "app window driven by the agent" }, verifications: [...verifiedDoors(false), rec("app window driven by the agent", "gemini")] });
  const babysat = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": { label: "app window driven by the agent", midRunInput: true } }, verifications: [...verifiedDoors(false), rec("app window driven by the agent", "gemini")] });
  assert.equal(babysat.lanes.find((l) => l.stepId === "attack-a").door, "app window driven by the agent");
  assert.equal(babysat.hasMidRunInput, true);
  assert.ok(babysat.lines.some((l) => /will need you again mid-run/.test(l)));
  assert.notEqual(plain.planId, babysat.planId);
});

test("CLI gate: a mid-run-input plan needs the acceptance recorded at approve time", async () => {
  const env = {
    ...process.env,
    RICOMMIT_DECISIONS_FILE: "/tmp/ricommit-plan-test-decisions2.json",
    RICOMMIT_APPROVALS_FILE: "/tmp/ricommit-plan-test-approvals2.json",
  };
  const surfaces = JSON.stringify({ primary: { label: "driven app window", midRunInput: true } });
  const planned = JSON.parse((await run("node", ["bin/ricommit.mjs", "plan", "second-opinion", "--brief", "gate test 2", "--demo", "--surfaces", surfaces], { cwd: process.cwd(), env })).stdout);
  assert.equal(planned.plan.hasMidRunInput, true);
  const plainApproval = JSON.parse((await run("node", ["bin/ricommit.mjs", "approve", planned.plan.planId, "--consent", "go"], { cwd: process.cwd(), env })).stdout);
  const refused = await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test 2", "--demo", "--surfaces", surfaces, "--approval", plainApproval.approvalToken], { cwd: process.cwd(), env })
    .then(() => null, (e) => JSON.parse(e.stdout));
  assert.equal(refused.status, "mid_run_input_not_accepted");
  const accepting = JSON.parse((await run("node", ["bin/ricommit.mjs", "approve", planned.plan.planId, "--consent", "go, and yes I accept mid-run taps", "--accept-mid-run-input"], { cwd: process.cwd(), env })).stdout);
  const done = JSON.parse((await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test 2", "--demo", "--surfaces", surfaces, "--approval", accepting.approvalToken], { cwd: process.cwd(), env })).stdout);
  assert.equal(done.status, "completed");
});

test("approved fallbacks ride in the plan, are read out, and are hash-bound", () => {
  const v = [...verifiedDoors(false), rec("the Gemini program on this computer", "gemini"), rec("Gemini web chat in the user's browser", "gemini")];
  const noFb = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": "the Gemini program on this computer" }, verifications: v });
  const withFb = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": { label: "the Gemini program on this computer", fallback: "Gemini web chat in the user's browser" } }, verifications: v });
  const lane = withFb.lanes.find((l) => l.stepId === "attack-a");
  assert.equal(lane.fallback, "Gemini web chat in the user's browser");
  assert.ok(withFb.lines.some((l) => /approved fallback is: Gemini web chat/.test(l)));
  assert.notEqual(noFb.planId, withFb.planId);
});

test("the verification gate covers fallbacks too (round-4: they used to skip it)", () => {
  const v = [...verifiedDoors(false), rec("the Gemini program on this computer", "gemini")];
  const p = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": { label: "the Gemini program on this computer", fallback: "Gemini web chat in the user's browser" } }, verifications: v });
  assert.equal(p.status, "verification_required");
  assert.ok(p.missing.some((m) => /fallback/.test(m.duty)));
});

test("a fallback that needs the user mid-run flags the whole plan", () => {
  const v = [...verifiedDoors(false), rec("the Gemini program on this computer", "gemini"), rec("driven app window", "gemini")];
  const p = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": { label: "the Gemini program on this computer", fallback: { label: "driven app window", midRunInput: true } } }, verifications: v });
  assert.equal(p.lanes.find((l) => l.stepId === "attack-a").midRunInput, false);
  assert.equal(p.hasMidRunInput, true);
  assert.ok(p.lines.some((l) => /will need you again mid-run/.test(l)));
});

test("every plan carries a time budget and says the run never waits silently", () => {
  const p = buildPlan({ recipeId: "second-opinion", brief: "x", live: true, rounds: 2, verifications: verifiedDoors(true) });
  assert.ok(p.runBudgetSecs > 0);
  for (const lane of p.lanes) assert.ok(lane.budgetSecs > 0);
  assert.ok(p.lines.some((l) => /Time budget:/.test(l) && /never waits silently/.test(l)));
});

test("verification gate: every lane needs a fresh connected record from its own provider", () => {
  const surfaces = { "attack-a": "Codex inside T3 Code on the PC" };
  const base = { recipeId: "red-team", brief: "x", live: false, surfaces, requireVerification: true };
  const refused = buildPlan({ ...base, verifications: [] });
  assert.equal(refused.status, "verification_required");
  assert.equal(refused.missing[0].stepId, "attack-a");
  const notSignedIn = buildPlan({ ...base, verifications: [{ surface: "Codex inside T3 Code on the PC", provider: "gemini", state: "not-signed-in", at: new Date().toISOString() }] });
  assert.equal(notSignedIn.status, "verification_required");
  const stale = buildPlan({ ...base, verifications: [{ surface: "Codex inside T3 Code on the PC", provider: "gemini", state: "connected", at: new Date(Date.now() - 2 * 3600 * 1000).toISOString() }] });
  assert.equal(stale.status, "verification_required");
  // attack-a is a gemini lane: a connected record from a DIFFERENT
  // provider for the same surface label must not vouch for it.
  const wrongProvider = buildPlan({ ...base, verifications: [{ surface: "Codex inside T3 Code on the PC", provider: "claude", state: "connected", at: new Date().toISOString() }, ...verifiedDoors(false)] });
  assert.equal(wrongProvider.status, "verification_required");
  const okPlan = buildPlan({ ...base, verifications: [{ surface: "Codex inside T3 Code on the PC", provider: "gemini", state: "connected", at: new Date().toISOString() }, ...verifiedDoors(false)] });
  assert.ok(okPlan.planId, "fresh connected record from the lane's provider lets the plan build");
});

test("freshConnected: future-dated records are not fresh, and a newer failure revokes (round-4)", async () => {
  const { freshConnected } = await import("../src/verify.js");
  const surface = "S";
  const future = [{ surface, provider: "gemini", state: "connected", at: new Date(Date.now() + 3600 * 1000).toISOString() }];
  assert.equal(freshConnected(future, surface, "gemini"), false);
  const revoked = [
    { surface, provider: "gemini", state: "connected", at: new Date(Date.now() - 5 * 60 * 1000).toISOString() },
    { surface, provider: "gemini", state: "not-signed-in", at: new Date().toISOString() },
  ];
  assert.equal(freshConnected(revoked, surface, "gemini"), false);
  const fresh = [{ surface, provider: "gemini", state: "connected", at: new Date().toISOString() }];
  assert.equal(freshConnected(fresh, surface, "gemini"), true);
});

test("verification store round-trips and validates states and providers", async () => {
  const { recordVerification, loadVerifications } = await import("../src/verify.js");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const f = join(tmpdir(), `ricommit-verify-${Date.now()}.json`);
  const rec1 = recordVerification(f, { surface: "S", provider: "codex", state: "connected", note: "n" });
  assert.equal(rec1.state, "connected");
  assert.equal(loadVerifications(f).length, 1);
  assert.throws(() => recordVerification(f, { surface: "S", state: "maybe" }), /state/);
  assert.throws(() => recordVerification(f, { surface: "S", provider: "gpt-9", state: "connected" }), /provider/);
  assert.throws(() => recordVerification(f, { surface: "   ", state: "connected" }), /surface/);
});

test("approval store: tokens are single-use, expiring, and manifest-bound", async () => {
  const { savePlan, issueApproval, consumeApproval } = await import("../src/approval.js");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const f = join(tmpdir(), `ricommit-approvals-${Date.now()}.json`);
  savePlan(f, { planId: "abc123", canonical: { recipeId: "red-team" }, manifestHash: "hash-1" });
  assert.throws(() => issueApproval(f, { planId: "abc123", consent: "  " }), /consent|words/i);
  const { token, record } = issueApproval(f, { planId: "abc123", consent: "yes go" });
  assert.ok(token);
  const wrong = consumeApproval(f, { token, manifestHash: "hash-2" });
  assert.equal(wrong.ok, false);
  const okUse = consumeApproval(f, { token, manifestHash: "hash-1" });
  assert.equal(okUse.ok, true);
  const replay = consumeApproval(f, { token, manifestHash: "hash-1" });
  assert.equal(replay.ok, false);
  assert.match(replay.reason, /already used/);
  const second = issueApproval(f, { planId: "abc123", consent: "yes again" });
  const expired = consumeApproval(f, { token: second.token, manifestHash: "hash-1", now: Date.now() + 31 * 60 * 1000 });
  assert.equal(expired.ok, false);
  assert.match(expired.reason, /expired/);
  assert.ok(record.expiresAt);
});

test("host-driven lanes: record-lane + collect completes a run the CLI cannot drive", async () => {
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ricommit-host-"));
  const env = {
    ...process.env,
    RICOMMIT_DECISIONS_FILE: join(dir, "decisions.json"),
    RICOMMIT_APPROVALS_FILE: join(dir, "approvals.json"),
    RICOMMIT_HOST_RUNS_FILE: join(dir, "host-runs.json"),
  };
  const surfaces = JSON.stringify({ "attack-a": "Gemini web chat", "attack-b": "Claude web chat", synthesis: "Codex web chat" });
  const planned = JSON.parse((await run("node", ["bin/ricommit.mjs", "plan", "red-team", "--brief", "host driven test", "--demo", "--surfaces", surfaces], { cwd: process.cwd(), env })).stdout);
  const approved = JSON.parse((await run("node", ["bin/ricommit.mjs", "approve", planned.plan.planId, "--consent", "yes"], { cwd: process.cwd(), env })).stdout);
  const laneFile = (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; };
  // Delivery receipts (Dec 19, 2026): every lane's answer must open
  // with its RECEIPT line — the lane's token from the plan plus the
  // last line of the evidence (here, the brief itself).
  const receiptLine = (stepId) => {
    const lane = planned.plan.lanes.find((l) => l.stepId === stepId);
    return `RECEIPT ${lane.receipt.token} | ${lane.receipt.tail}`;
  };
  const a = laneFile("a.md", `${receiptLine("attack-a")}\nRisks everywhere.\nCLAIMS:\n- risk | high | it breaks`);
  const b = laneFile("b.md", `${receiptLine("attack-b")}\nAssumptions everywhere.\nCLAIMS:\n- risk | low | it holds`);
  const s = laneFile("s.md", `${receiptLine("synthesis")}\nFix the risk first.\nCLAIMS:\n- risk | high | fix it`);
  const first = JSON.parse((await run("node", ["bin/ricommit.mjs", "record-lane", "--approval", approved.approvalToken, "--step", "attack-a", "--file", a], { cwd: process.cwd(), env })).stdout);
  assert.ok(first.runId);
  assert.deepEqual(first.missingLanes.sort(), ["attack-b", "synthesis"]);
  await run("node", ["bin/ricommit.mjs", "record-lane", "--run", first.runId, "--step", "attack-b", "--file", b], { cwd: process.cwd(), env });
  await run("node", ["bin/ricommit.mjs", "record-lane", "--run", first.runId, "--step", "synthesis", "--file", s], { cwd: process.cwd(), env });
  const collected = JSON.parse((await run("node", ["bin/ricommit.mjs", "collect", "--run", first.runId], { cwd: process.cwd(), env })).stdout);
  assert.equal(collected.status, "completed");
  assert.equal(collected.disagreements.length, 1);
  assert.equal(collected.synthesis, "Fix the risk first.");
  assert.ok(collected.decisionId);
});
