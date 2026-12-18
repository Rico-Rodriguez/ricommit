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
