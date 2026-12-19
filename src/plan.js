// The pre-flight plan: what a run WILL do, stated before anything runs.
//
// Owner's rule (Dec 18, 2026): ask before EVERY run, no exceptions.
// The CLI enforces it mechanically — `run` refuses without an approval
// token that matches the plan's id, and the plan id is a hash of the
// plan's contents, so approving one plan cannot be replayed for a
// different job, different helpers, or different rounds.

import { createHash } from "node:crypto";
import { getRecipe } from "./recipes.js";
import { modelFor } from "./models.js";
import { estimateRun } from "./quota.js";
import { captureFileFor } from "./capture.js";
import { freshConnected } from "./verify.js";

const PROVIDER_NAMES = { codex: "Codex", claude: "Claude", gemini: "Gemini" };

// Where a lane runs, in plain words. CLI-routed lanes run in the helper's
// own program on this machine (door 1). Simulated lanes are labeled demo.
export function doorFor(provider, { live } = {}) {
  if (!live) return "demo mode (simulated — no real helper runs)";
  const name = PROVIDER_NAMES[provider] || provider;
  return `the ${name} program on this computer`;
}

export function buildPlan({ recipeId, brief, assignments = null, rounds = 1, live = false, backendLabel = null, surfaces = null, verifications = null, requireVerification = false } = {}) {
  const recipe = getRecipe(recipeId);
  if (!recipe) throw new Error(`Unknown recipe: ${recipeId}`);
  const lanes = recipe.steps.map((step) => {
    const a = (assignments && assignments[step.id]) || {};
    const provider = a.provider || step.provider;
    const effort = a.effort || step.effort || "balanced";
    // The surface — WHERE the lane actually runs (which program, on
    // which machine, or a web chat, or another agent) — is part of the
    // plan the user approves, not an execution detail the agent picks
    // afterward. Host-declared surfaces override the derived door and
    // are bound into the plan id like everything else.
    //
    // A surface may be declared as a plain string (its label) or as
    // { label, midRunInput } — midRunInput:true marks a surface that
    // needs the user again mid-run (expiring control approvals, codes,
    // taps). The Dec 18, 2026 UI/UX pass proved such surfaces break
    // runs: approvals timed out and, on the owner's report, never
    // reached him at all. A plan containing one is flagged, and the
    // CLI refuses to run it unless the user explicitly accepted that
    // cost in advance (see bin/ricommit.mjs).
    const declared = surfaces && surfaces[step.id];
    const label = typeof declared === "string" ? declared : declared && declared.label;
    const midRunInput = Boolean(declared && typeof declared === "object" && declared.midRunInput);
    // Approved fallback (owner's rule, Dec 18, 2026 night): in Step 0
    // the user names, per lane or for the whole run, which fallback
    // route the agent may take WITHOUT asking again if the primary
    // route fails — a shell route to their machine, a driven window, a
    // web chat. A fallback declared here is part of the approved plan
    // and hashed into the plan id; it is the ONLY substitution a run
    // may ever make on its own. Anything not declared here still stops
    // the run for a user decision.
    const fb = declared && typeof declared === "object" ? declared.fallback : null;
    const fallback = fb ? (typeof fb === "string" ? fb : fb.label || null) : null;
    const fallbackMidRunInput = Boolean(fb && typeof fb === "object" && fb.midRunInput);
    // Time budget (owner's rule, same night): every lane carries a
    // wall-clock budget, and the run carries a total. A step that
    // exceeds its budget is STALLED — the host fires the approved
    // fallback or stops and reports. Silent waiting is a product
    // failure, not patience. CLI lanes default to the backend's own
    // hard timeout (300s); host-driven lanes declare budgetSecs.
    const budgetSecs = (declared && typeof declared === "object" && declared.budgetSecs) || 300;
    return {
      stepId: step.id,
      duty: step.role,
      provider,
      effort,
      modelClass: modelFor(provider, effort).class,
      door: label || doorFor(provider, { live }),
      // Capture-by-design: where this lane's answer lands as a file.
      // Part of the plan, so the user approves the collection route too.
      capture: captureFileFor(recipe.id, step.id),
      midRunInput,
      fallback,
      fallbackMidRunInput,
      budgetSecs,
    };
  });
  // Verification gate (Dec 18, 2026, night — the owner's enforcement
  // ask): when the caller requires it, every lane staffed on a DECLARED
  // surface must be backed by a fresh "connected" verification record
  // for that exact surface. No record, no plan. This makes the Step 0
  // order — verify, then staff, then plan — mechanical instead of
  // prose: an agent literally cannot produce an approvable plan for a
  // surface it has not first checked and recorded.
  if (requireVerification && surfaces) {
    const missing = lanes
      .filter((l) => surfaces[l.stepId] && !freshConnected(verifications, l.door))
      .map((l) => ({ stepId: l.stepId, duty: l.duty, surface: l.door }));
    if (missing.length) {
      return {
        status: "verification_required",
        missing,
        lines: [
          "This plan cannot be built yet — these lanes are staffed on surfaces that have not been verified:",
          ...missing.map((m) => `${m.duty}: ${m.surface} — no fresh record of it being checked and found connected.`),
          "Verify each surface first (Step 0b), record the result with the verify command, then build the plan. Staffing from memory or assumption is exactly what this gate exists to stop.",
        ],
      };
    }
  }
  const estimate = estimateRun(recipe, brief || "", { assignments });
  const plan = {
    recipeId: recipe.id,
    recipeName: recipe.name,
    rounds,
    roundCap: recipe.roundCap,
    lanes,
    estimatedTokens: estimate.perRoundTokens * rounds,
    maxTokens: estimate.maxTokens,
    live,
    backendLabel,
    requiresApproval: true,
    // Worst case counts: if a lane's FALLBACK needs the user mid-run,
    // the plan says so up front, even when the primary route does not.
    hasMidRunInput: lanes.some((l) => l.midRunInput || l.fallbackMidRunInput),
    runBudgetSecs: lanes.reduce((sum, l) => sum + l.budgetSecs, 0) * rounds,
  };
  plan.planId = createHash("sha256")
    .update(JSON.stringify({ recipeId: plan.recipeId, brief: brief || "", rounds, lanes: lanes.map((l) => [l.stepId, l.provider, l.effort, l.door, l.capture, l.midRunInput, l.fallback, l.fallbackMidRunInput, l.budgetSecs]), live }))
    .digest("hex")
    .slice(0, 12);
  const mins = (s) => `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? "" : "s"}`;
  // Plain-language lines for the host agent to read to the user verbatim.
  plan.lines = [
    `Job: ${recipe.name} — at most ${recipe.roundCap} round${recipe.roundCap === 1 ? "" : "s"}, running ${rounds}.`,
    ...lanes.map((l) => `${l.duty}: ${PROVIDER_NAMES[l.provider] || l.provider} (${l.modelClass} class, ${l.effort} effort), running in ${l.door}. Its answer is saved to ${l.capture}.${l.fallback ? ` If that route fails, the approved fallback is: ${l.fallback}.` : ""}`),
    ...(plan.hasMidRunInput
      ? [`Warning: ${lanes.filter((l) => l.midRunInput || l.fallbackMidRunInput).map((l) => l.duty).join(", ")} will need you again mid-run (a tap, a code, or an approval on that surface). Runs are meant to need you once — for this plan's approval. Only say yes if you accept being pulled back in.`]
      : []),
    `Time budget: each helper gets up to ${mins(Math.max(...lanes.map((l) => l.budgetSecs)))}; if the whole job runs past about ${mins(plan.runBudgetSecs)}, it stops and reports what it has. It never waits silently.`,
    `Estimated usage: about ${(estimate.perRoundTokens * rounds).toLocaleString()} tokens for ${rounds} round${rounds === 1 ? "" : "s"} (at most ${estimate.maxTokens.toLocaleString()} if every allowed round runs). Nothing runs until you say yes.`,
  ];
  return plan;
}
