// Recipe engine: translates a recipe + brief into lane steps, enforces the
// hard round cap, and assembles synthesis + disagreements.
//
// Round model: one full pass over the recipe's steps is one round. A recipe
// with a critique step may loop (draft→critique→revise) for extra rounds,
// but the engine NEVER starts a round beyond recipe.roundCap — it stops
// and reports status "capped" instead of looping.

import { getRecipe, fillPrompt } from "./recipes.js";
import { estimateRun } from "./quota.js";
import { findDisagreements } from "./disagreement.js";
import { simulatedLaneRun } from "./simulated.js";

export class RoundCapError extends Error {}

export async function runRecipe({ recipeId, brief, mode = "simulated", mcpClient = null, requestedRounds = 1, onStep = null }) {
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
  if (mode === "live" && !mcpClient) throw new Error("Live mode needs a T3 connection.");

  const lanes = [];
  const outputs = {};
  let tokensUsed = 0;
  let roundsRun = 0;

  for (let round = 1; round <= requestedRounds; round++) {
    if (round > recipe.roundCap) break; // belt and braces: never exceed the cap
    roundsRun = round;
    for (const step of recipe.steps) {
      const prompt = fillPrompt(step.prompt, brief, outputs);
      let result;
      if (mode === "live") {
        result = await mcpClient.delegateTask({ provider: step.provider, prompt });
        result.role = step.role;
      } else {
        result = simulatedLaneRun({ provider: step.provider, role: step.role, prompt, brief, step });
      }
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
    mode,
    roundsRun,
    roundCap: recipe.roundCap,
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
