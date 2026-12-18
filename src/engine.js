// Recipe engine: translates a recipe + brief into lane steps, enforces the
// hard round cap, and assembles synthesis + disagreements.
//
// The engine depends ONLY on the orchestration backend interface
// (src/backends/BackendInterface.js): healthCheck() + runStep().
// It has no knowledge of T3 Code, MCP, CLIs, or any wire protocol —
// swapping or adding a backend never touches this file.
//
// Round model: one full pass over the recipe's steps is one round. The
// engine NEVER starts a round beyond recipe.roundCap — it stops and
// reports status "capped" instead of looping.

import { getRecipe, fillPrompt } from "./recipes.js";
import { estimateRun } from "./quota.js";
import { findDisagreements } from "./disagreement.js";
import { assertBackend } from "./backends/BackendInterface.js";
import { SimulatedBackend } from "./backends/SimulatedBackend.js";
import { T3McpBackend } from "./backends/T3McpBackend.js";

export class RoundCapError extends Error {}

// Backward-compatible shim: older callers passed {mode, mcpClient}.
// New callers pass {backend} directly.
function resolveBackend({ backend, mode, mcpClient }) {
  if (backend) return assertBackend(backend);
  if (mode === "live") {
    if (mcpClient && typeof mcpClient.runStep === "function") return assertBackend(mcpClient);
    if (mcpClient && typeof mcpClient.delegateTask === "function") {
      // Adapt a raw MCP-shaped client to the backend interface.
      return {
        name: "t3-mcp", label: "T3 Code (live)",
        healthCheck: () => mcpClient.healthCheck(),
        runStep: async ({ provider, role, prompt }) => ({ role, ...(await mcpClient.delegateTask({ provider, prompt })) }),
      };
    }
    return new T3McpBackend();
  }
  return new SimulatedBackend();
}

export async function runRecipe({ recipeId, brief, backend = null, mode = null, mcpClient = null, requestedRounds = 1, onStep = null }) {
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

  const runner = resolveBackend({ backend, mode, mcpClient });

  const lanes = [];
  const outputs = {};
  let tokensUsed = 0;
  let roundsRun = 0;

  for (let round = 1; round <= requestedRounds; round++) {
    if (round > recipe.roundCap) break; // belt and braces: never exceed the cap
    roundsRun = round;
    for (const step of recipe.steps) {
      const prompt = fillPrompt(step.prompt, brief, outputs);
      const result = await runner.runStep({ provider: step.provider, role: step.role, prompt, brief, step });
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
