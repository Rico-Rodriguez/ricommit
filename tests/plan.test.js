import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { buildPlan } from "../src/plan.js";

const run = promisify(execFile);

test("plan resolves defaults and assignment overrides, with doors in plain words", () => {
  const p = buildPlan({
    recipeId: "second-opinion",
    brief: "Should I refinance?",
    assignments: { second: { provider: "codex", effort: "deep" } },
    rounds: 1,
    live: true,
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
  const base = buildPlan({ recipeId: "red-team", brief: "x", live: false });
  const declared = buildPlan({
    recipeId: "red-team", brief: "x", live: false,
    surfaces: { "attack-a": "web chat — Gemini in the user's browser" },
  });
  assert.equal(declared.lanes.find((l) => l.stepId === "attack-a").door, "web chat — Gemini in the user's browser");
  assert.notEqual(base.planId, declared.planId);
});

test("plan id is stable for the same plan and changes when the plan changes", () => {
  const a = buildPlan({ recipeId: "second-opinion", brief: "x", live: true });
  const b = buildPlan({ recipeId: "second-opinion", brief: "x", live: true });
  const c = buildPlan({ recipeId: "second-opinion", brief: "y", live: true });
  const d = buildPlan({ recipeId: "second-opinion", brief: "x", live: true, assignments: { second: { provider: "codex" } } });
  assert.equal(a.planId, b.planId);
  assert.notEqual(a.planId, c.planId);
  assert.notEqual(a.planId, d.planId);
});

test("CLI gate: run without approval is refused and returns the plan; approved demo run completes", async () => {
  const env = { ...process.env, RICOMMIT_DECISIONS_FILE: "/tmp/ricommit-plan-test-decisions.json" };
  const refused = await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test", "--demo"], { cwd: process.cwd(), env })
    .then(() => null, (e) => JSON.parse(e.stdout));
  assert.equal(refused.status, "approval_required");
  assert.ok(refused.plan.planId);

  const planned = JSON.parse((await run("node", ["bin/ricommit.mjs", "plan", "second-opinion", "--brief", "gate test", "--demo"], { cwd: process.cwd(), env })).stdout);
  assert.equal(planned.plan.planId, refused.plan.planId);

  const done = JSON.parse((await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test", "--demo", "--approved", planned.plan.planId], { cwd: process.cwd(), env })).stdout);
  assert.equal(done.status, "completed");
  assert.equal(done.plan.planId, planned.plan.planId);
});

test("every lane carries its capture file, named in the plan lines", () => {
  const p = buildPlan({ recipeId: "red-team", brief: "x", live: true });
  for (const lane of p.lanes) {
    assert.equal(lane.capture, `ricommit-out/red-team-${lane.stepId}.md`);
    assert.ok(p.lines.some((l) => l.includes(lane.capture)), `plan lines name ${lane.capture}`);
  }
  assert.equal(p.hasMidRunInput, false);
});

test("a mid-run-input surface is flagged, warned about, and bound into the plan id", () => {
  const plain = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": "app window driven by the agent" } });
  const babysat = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": { label: "app window driven by the agent", midRunInput: true } } });
  assert.equal(babysat.lanes.find((l) => l.stepId === "attack-a").door, "app window driven by the agent");
  assert.equal(babysat.hasMidRunInput, true);
  assert.ok(babysat.lines.some((l) => /will need you again mid-run/.test(l)));
  assert.notEqual(plain.planId, babysat.planId);
});

test("CLI gate: a mid-run-input plan is refused without explicit acceptance, runs with it", async () => {
  const env = { ...process.env, RICOMMIT_DECISIONS_FILE: "/tmp/ricommit-plan-test-decisions2.json" };
  const surfaces = JSON.stringify({ primary: { label: "driven app window", midRunInput: true } });
  const planned = JSON.parse((await run("node", ["bin/ricommit.mjs", "plan", "second-opinion", "--brief", "gate test 2", "--demo", "--surfaces", surfaces], { cwd: process.cwd(), env })).stdout);
  assert.equal(planned.plan.hasMidRunInput, true);
  const refused = await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test 2", "--demo", "--surfaces", surfaces, "--approved", planned.plan.planId], { cwd: process.cwd(), env })
    .then(() => null, (e) => JSON.parse(e.stdout));
  assert.equal(refused.status, "mid_run_input_not_accepted");
  const done = JSON.parse((await run("node", ["bin/ricommit.mjs", "run", "second-opinion", "--brief", "gate test 2", "--demo", "--surfaces", surfaces, "--approved", planned.plan.planId, "--accept-mid-run-input"], { cwd: process.cwd(), env })).stdout);
  assert.equal(done.status, "completed");
});

test("approved fallbacks ride in the plan, are read out, and are hash-bound", () => {
  const noFb = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": "the Gemini program on this computer" } });
  const withFb = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": { label: "the Gemini program on this computer", fallback: "Gemini web chat in the user's browser" } } });
  const lane = withFb.lanes.find((l) => l.stepId === "attack-a");
  assert.equal(lane.fallback, "Gemini web chat in the user's browser");
  assert.ok(withFb.lines.some((l) => /approved fallback is: Gemini web chat/.test(l)));
  assert.notEqual(noFb.planId, withFb.planId);
});

test("a fallback that needs the user mid-run flags the whole plan", () => {
  const p = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces: { "attack-a": { label: "the Gemini program on this computer", fallback: { label: "driven app window", midRunInput: true } } } });
  assert.equal(p.lanes.find((l) => l.stepId === "attack-a").midRunInput, false);
  assert.equal(p.hasMidRunInput, true);
  assert.ok(p.lines.some((l) => /will need you again mid-run/.test(l)));
});

test("every plan carries a time budget and says the run never waits silently", () => {
  const p = buildPlan({ recipeId: "second-opinion", brief: "x", live: true, rounds: 2 });
  assert.ok(p.runBudgetSecs > 0);
  for (const lane of p.lanes) assert.ok(lane.budgetSecs > 0);
  assert.ok(p.lines.some((l) => /Time budget:/.test(l) && /never waits silently/.test(l)));
});

test("verification gate: a declared surface with no fresh connected record cannot be planned", () => {
  const surfaces = { "attack-a": "Codex inside T3 Code on the PC" };
  const refused = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces, requireVerification: true, verifications: [] });
  assert.equal(refused.status, "verification_required");
  assert.equal(refused.missing[0].stepId, "attack-a");
  const notSignedIn = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces, requireVerification: true, verifications: [{ surface: "Codex inside T3 Code on the PC", state: "not-signed-in", at: new Date().toISOString() }] });
  assert.equal(notSignedIn.status, "verification_required");
  const stale = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces, requireVerification: true, verifications: [{ surface: "Codex inside T3 Code on the PC", state: "connected", at: new Date(Date.now() - 2 * 3600 * 1000).toISOString() }] });
  assert.equal(stale.status, "verification_required");
  const okPlan = buildPlan({ recipeId: "red-team", brief: "x", live: false, surfaces, requireVerification: true, verifications: [{ surface: "Codex inside T3 Code on the PC", state: "connected", at: new Date().toISOString() }] });
  assert.ok(okPlan.planId, "fresh connected record lets the plan build");
});

test("verification store round-trips and validates states", async () => {
  const { recordVerification, loadVerifications } = await import("../src/verify.js");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const f = join(tmpdir(), `ricommit-verify-${Date.now()}.json`);
  const rec = recordVerification(f, { surface: "S", provider: "codex", state: "connected", note: "n" });
  assert.equal(rec.state, "connected");
  assert.equal(loadVerifications(f).length, 1);
  assert.throws(() => recordVerification(f, { surface: "S", state: "maybe" }), /state/);
});
