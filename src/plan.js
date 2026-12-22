// The pre-flight plan: what a run WILL do, stated before anything runs.
//
// Owner's rule (Dec 18, 2026): ask before EVERY run, no exceptions.
// Since the round-4 self-audit, the plan is built from the canonical
// run inputs (src/canonical.js) — the same normalization the engine
// executes — and the plan id is a hash of that canonical form,
// attachments included. The plan id identifies the plan; the APPROVAL
// is a separate single-use token (src/approval.js) bound to the same
// hash, so approving one plan can never authorize a different job,
// different helpers, different attachments, or different rounds.

import { getRecipe } from "./recipes.js";
import { modelFor } from "./models.js";
import { estimateRun } from "./quota.js";
import { captureFileFor } from "./capture.js";
import { freshConnected } from "./verify.js";
import { canonicalizeRunInputs, planIdFor, manifestHash, SUPPLIED_DRAFT_STEP } from "./canonical.js";
import { receiptFor } from "./receipts.js";

const PROVIDER_NAMES = { codex: "Codex", claude: "Claude", gemini: "Gemini" };

// Where a lane runs, in plain words. CLI-routed lanes run in the helper's
// own program on this machine (door 1). Simulated lanes are labeled demo.
export function doorFor(provider, { live } = {}) {
  if (!live) return "demo mode (simulated — no real helper runs)";
  const name = PROVIDER_NAMES[provider] || provider;
  return `the ${name} program on this computer`;
}

export function buildPlan({ recipeId, brief, assignments = null, rounds = 1, live = false, backendLabel = null, surfaces = null, attachments = [], verifications = null, requireVerification = true, suppliedDraft = null } = {}) {
  const recipe = getRecipe(recipeId);
  if (!recipe) throw new Error(`Unknown recipe: ${recipeId}`);
  // Throws on unknown steps, unknown providers, invalid effort,
  // out-of-range rounds — a plan that cannot be built exactly as
  // specified does not exist, instead of a plan that quietly means
  // something else at run time.
  const canonical = canonicalizeRunInputs({ recipe, brief, assignments, surfaces, attachments, rounds, live, suppliedDraft });
  const suppliedStep = canonical.suppliedDraft ? SUPPLIED_DRAFT_STEP : null;
  // Capture files are scoped to this plan (see src/capture.js); the
  // engine derives the same scope from the same canonical form.
  const captureScope = planIdFor(canonical).slice(0, 8);
  const lanes = recipe.steps.map((step) => {
    const { provider, effort } = canonical.assignments[step.id];
    const surface = canonical.surfaces[step.id] || null;
    const supplied = step.id === suppliedStep;
    return {
      stepId: step.id,
      duty: step.role,
      // A supplied draft has no helper: the owner is the source, and
      // the plan says so instead of naming a lane that never runs.
      supplied,
      provider: supplied ? "owner" : provider,
      effort,
      modelClass: supplied ? "supplied" : modelFor(provider, effort).class,
      door: supplied ? "supplied by you — no helper runs" : (surface ? surface.label : doorFor(provider, { live })),
      // Capture-by-design: where this lane's answer lands as a file.
      // Part of the plan, so the user approves the collection route too.
      capture: captureFileFor(recipe.id, step.id, 1, captureScope),
      midRunInput: surface ? surface.midRunInput : false,
      fallback: surface && surface.fallback ? surface.fallback.label : null,
      fallbackMidRunInput: surface && surface.fallback ? surface.fallback.midRunInput : false,
      budgetSecs: surface ? surface.budgetSecs : 300,
    };
  });
  // Verification gate (owner's enforcement ask, Dec 18, 2026; made
  // unconditional by the round-4 self-audit): EVERY lane — declared
  // surface or derived program door, primary AND fallback — must be
  // backed by a fresh "connected" verification record for that exact
  // surface from that lane's provider. No record, no plan. The gate
  // used to apply only when the caller passed --surfaces, which made
  // it opt-in; the SKILL.md examples omitted --surfaces, so the
  // cheapest path skipped the gate entirely. Demo mode is the only
  // exemption, and demo plans are labeled as simulated.
  if (requireVerification) {
    const missing = [];
    for (const l of lanes) {
      if (l.supplied) continue; // the owner needs no sign-in check
      if (!freshConnected(verifications, l.door, l.provider)) {
        missing.push({ stepId: l.stepId, duty: l.duty, surface: l.door });
      }
      if (l.fallback && !freshConnected(verifications, l.fallback, l.provider)) {
        missing.push({ stepId: l.stepId, duty: `${l.duty} (fallback)`, surface: l.fallback });
      }
    }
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
  const estimate = estimateRun(recipe, canonical.brief, { assignments: canonical.assignments, attachments });
  // A supplied draft spends no helper usage: take its step back out
  // of the estimate so the user approves real numbers.
  const suppliedSaving = canonical.suppliedDraft
    ? (estimate.steps.find((s) => s.stepId === SUPPLIED_DRAFT_STEP)?.estTokens || 0)
    : 0;
  const plan = {
    recipeId: recipe.id,
    recipeName: recipe.name,
    rounds,
    roundCap: recipe.roundCap,
    lanes,
    estimatedTokens: (estimate.perRoundTokens - suppliedSaving) * rounds,
    maxTokens: estimate.maxTokens - suppliedSaving * recipe.roundCap,
    live,
    backendLabel,
    requiresApproval: true,
    // Worst case counts: if a lane's FALLBACK needs the user mid-run,
    // the plan says so up front, even when the primary route does not.
    hasMidRunInput: lanes.some((l) => l.midRunInput || l.fallbackMidRunInput),
    runBudgetSecs: lanes.reduce((sum, l) => sum + l.budgetSecs, 0) * rounds,
    attachments: canonical.attachments,
    manifestHash: manifestHash(canonical),
    canonical,
  };
  plan.planId = planIdFor(canonical);
  // Delivery receipts (src/receipts.js): every helper lane carries
  // the check token it must echo, bound to this plan's manifest. The
  // host puts the token in the lane's packet; record-lane refuses a
  // lane whose answer does not open with the receipt. A supplied
  // draft needs no receipt — the owner is its source.
  for (const l of plan.lanes) {
    if (!l.supplied) l.receipt = receiptFor(canonical, plan.manifestHash, l.stepId);
  }
  const mins = (s) => (s < 90 ? `${s} second${s === 1 ? "" : "s"}` : `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? "" : "s"}`);
  const budgets = [...new Set(lanes.map((l) => l.budgetSecs))];
  const budgetLine = budgets.length === 1
    ? `Time budget: each helper gets up to ${mins(budgets[0])}; if the whole job runs past about ${mins(plan.runBudgetSecs)}, it stops and reports what it has. It never waits silently.`
    : `Time budget: ${lanes.map((l) => `${l.duty} gets up to ${mins(l.budgetSecs)}`).join("; ")}; if the whole job runs past about ${mins(plan.runBudgetSecs)}, it stops and reports what it has. It never waits silently.`;
  // The brief itself is part of what the user approves (Astra audit
  // fix, Dec 21, 2026): the lines used to describe the team and the
  // estimate but never the actual question, so a user could approve a
  // job their agent had misunderstood — and a brief silently cut at
  // the 20,000-character limit was invisible at approval time.
  const briefPreview = canonical.brief.length <= 400
    ? canonical.brief
    : `${canonical.brief.slice(0, 400)}… (${canonical.brief.length.toLocaleString()} characters in total)`;
  // Plain-language lines for the host agent to read to the user verbatim.
  plan.lines = [
    `Job: ${recipe.name} — at most ${recipe.roundCap} round${recipe.roundCap === 1 ? "" : "s"}, running ${rounds}.`,
    `Your question: ${briefPreview}`,
    ...(canonical.briefTruncated
      ? [`Warning: your brief was longer than the 20,000-character limit, so this plan covers only the first 20,000 characters — the ending was cut before any helper sees it. Shorten the brief or split the job if the ending matters.`]
      : []),
    ...lanes.map((l) => l.supplied
      ? `${l.duty}: supplied by you (${canonical.suppliedDraft.name}, ${canonical.suppliedDraft.size.toLocaleString()} characters) — no helper writes it. The other lanes work on it exactly as you gave it.`
      : `${l.duty}: ${PROVIDER_NAMES[l.provider] || l.provider} (${l.modelClass} class, ${l.effort} effort), running in ${l.door}. Its answer is saved to ${l.capture}.${l.fallback ? ` If that route fails, the approved fallback is: ${l.fallback}.` : ""}`),
    ...(live && plan.lanes.some((l) => !l.supplied)
      ? [`Delivery receipts: each helper must open its answer by echoing a check token and the last line of the evidence. A lane whose echo is missing or wrong does not count — the run stops and names it instead of quietly continuing with fewer answers.`]
      : []),
    ...(canonical.attachments.length
      ? [`Attachments the helpers will see: ${canonical.attachments.map((a) => `${a.name} (${a.kind}${a.sentChars ? `, ${a.sentChars.toLocaleString()} characters` : ""}${a.truncated ? ", truncated to fit" : ""})`).join("; ")}.`]
      : []),
    ...(plan.hasMidRunInput
      ? [`Warning: ${lanes.filter((l) => l.midRunInput || l.fallbackMidRunInput).map((l) => l.duty).join(", ")} will need you again mid-run (a tap, a code, or an approval on that surface). Runs are meant to need you once — for this plan's approval. Only say yes if you accept being pulled back in.`]
      : []),
    budgetLine,
    `Estimated usage: about ${plan.estimatedTokens.toLocaleString()} tokens for ${rounds} round${rounds === 1 ? "" : "s"} (at most ${plan.maxTokens.toLocaleString()} if every allowed round runs). Nothing runs until you say yes.`,
  ];
  return plan;
}
