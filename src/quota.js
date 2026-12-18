// Quota / usage preview. Shown BEFORE a run starts — never after.
// Estimates are per-step token estimates from the recipe data, plus the
// hard round cap, so a user can see the maximum a run can consume.

export function estimateRun(recipe, brief = "") {
  const briefTokens = Math.ceil((brief || "").length / 4);
  const EFFORT_SCALE = { quick: 0.5, balanced: 1, deep: 1.8 };
  const steps = recipe.steps.map((s) => ({
    stepId: s.id,
    role: s.role,
    provider: s.provider,
    effort: s.effort || "balanced",
    estTokens: Math.round((s.estTokens + briefTokens) * (EFFORT_SCALE[s.effort] || 1)),
  }));
  const perRoundTokens = steps.reduce((a, s) => a + s.estTokens, 0);
  return {
    recipeId: recipe.id,
    recipeName: recipe.name,
    roundCap: recipe.roundCap,
    steps,
    perRoundTokens,
    // Worst case: every allowed round runs in full.
    maxTokens: perRoundTokens * recipe.roundCap,
    lanesUsed: [...new Set(recipe.steps.map((s) => s.provider))],
    note: "Runs use your existing signed-in helpers — no per-run bill. This is a usage estimate, not a charge.",
  };
}
