// Recipe engine: translates a recipe + brief into lane steps, enforces the
// hard round cap, and assembles synthesis + disagreements.
//
// The engine depends ONLY on the orchestration backend interface
// (src/backends/BackendInterface.js): healthCheck() + runStep().
// It has no knowledge of any backend's wire protocol or sign-in flow —
// swapping or adding a backend never touches this file.
//
// Round model: one full pass over the recipe's steps is one round. The
// engine NEVER starts a round beyond recipe.roundCap — it stops and
// reports status "capped" instead of looping.

import { getRecipe, fillPrompt } from "./recipes.js";
import { modelFor, EFFORTS } from "./models.js";
import { estimateRun } from "./quota.js";
import { findDisagreements } from "./disagreement.js";
import { assertBackend } from "./backends/BackendInterface.js";
import { SimulatedBackend } from "./backends/SimulatedBackend.js";

export class RoundCapError extends Error {}

function resolveBackend({ backend }) {
  if (backend) return assertBackend(backend);
  return new SimulatedBackend();
}

export async function runRecipe({ recipeId, brief, backend = null, requestedRounds = 1, onStep = null, assignments = null, attachments = [] }) {
  // Attachments: files, repo references, links, pasted text. The host
  // agent holds the user's whole project; each helper's packet carries
  // the attachment manifest plus the content of text attachments (the
  // host slices per duty in live use — see AGENT_GUIDE, "Inputs").
  const packetAttachments = (attachments || []).map((a) => ({
    name: String(a.name || "attachment").slice(0, 120),
    kind: ["file", "repo", "link", "text"].includes(a.kind) ? a.kind : "text",
    ref: a.ref ? String(a.ref).slice(0, 300) : null,
    content: a.content ? String(a.content).slice(0, 20000) : null,
  }));
  const attachmentBlock = packetAttachments.length
    ? "\n\nATTACHED CONTEXT:\n" + packetAttachments.map((a) =>
        a.content ? `--- ${a.name} (${a.kind}) ---\n${a.content}` : `--- ${a.name} (${a.kind}) --- ${a.ref || ""}`).join("\n")
    : "";
  const recipe = getRecipe(recipeId);
  if (!recipe) throw new Error(`Unknown recipe: ${recipeId}`);
  if (!brief || !brief.trim()) throw new Error("A brief is required.");

  // Hard cap enforcement, checked before anything runs.
  if (requestedRounds > recipe.roundCap) {
    return {
      status: "capped",
      recipeId,
      message: `This workflow is capped at ${recipe.roundCap} round(s). The run was stopped before starting — no usage was consumed.`,
      roundsRun: 0,
      lanes: [],
      tokensUsed: 0,
    };
  }

  const runner = resolveBackend({ backend });

  const lanes = [];
  const outputs = {};
  let tokensUsed = 0;
  let roundsRun = 0;

  for (let round = 1; round <= requestedRounds; round++) {
    if (round > recipe.roundCap) break; // belt and braces: never exceed the cap
    roundsRun = round;
    for (const step of recipe.steps) {
      // Who does this duty? The workflow's default, unless the user or
      // their agent reassigned it for this run. Assignments are data —
      // the engine only cares that the named helper can be run.
      const raw = (assignments && assignments[step.id]) || {};
      const a = typeof raw === "string" ? { provider: raw } : raw;
      const provider = a.provider || step.provider;
      const effort = EFFORTS.includes(a.effort) ? a.effort : (step.effort || "balanced");
      const tier = modelFor(provider, effort);
      const model = tier.model;
      const prompt = fillPrompt(step.prompt, brief, outputs) + attachmentBlock;
      const result = await runner.runStep({ provider, model, effort, role: step.role, prompt, brief, step });
      if (result.model === undefined) result.model = model;
      if (result.effort === undefined) result.effort = effort;
      result.modelClass = tier.class;
      result.stepId = step.id;
      result.round = round;
      lanes.push(result);
      outputs[step.id] = result.text;
      tokensUsed += result.tokensUsed || 0;
      if (onStep) onStep(result);
    }
  }

  const synthesisLane = [...lanes].reverse().find((l) => {
    const s = recipe.steps.find((x) => x.id === l.stepId);
    return s?.synthesis;
  });
  const { disagreements, agreements } = findDisagreements(lanes);

  return {
    status: "completed",
    recipeId,
    recipeName: recipe.name,
    brief,
    mode: runner.name,
    backend: runner.name,
    roundsRun,
    roundCap: recipe.roundCap,
    attachments: packetAttachments.map(({ name, kind, ref }) => ({ name, kind, ref })),
    lanes: lanes.map(({ claims, ...rest }) => ({ ...rest, claimCount: (claims || []).length })),
    laneClaims: lanes,
    synthesis: synthesisLane ? synthesisLane.text : (lanes[lanes.length - 1]?.text || ""),
    disagreements,
    agreements,
    tokensUsed,
    estimate: estimateRun(recipe, brief),
    finishedAt: new Date().toISOString(),
  };
}
