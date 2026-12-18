// Quota / usage preview. Shown BEFORE a run starts — never after.
// Round-2 fix: the estimate describes the run that will actually
// execute — per-duty provider/effort taken from the run's assignments,
// and attachment characters counted into every step's input — not just
// the recipe defaults.

const EFFORT_SCALE = { quick: 0.5, balanced: 1, deep: 1.8 };

export function estimateRun(recipe, brief = "", { assignments = null, attachments = [] } = {}) {
  const briefTokens = Math.ceil((brief || "").length / 4);
  const attachTokens = Math.ceil((attachments || []).reduce((n, a) => n + Math.min(String(a.content || "").length, 20000), 0) / 4);
  const steps = recipe.steps.map((s) => {
    const a = (assignments && assignments[s.id]) || {};
    const effort = a.effort || s.effort || "balanced";
    return {
      stepId: s.id,
      role: s.role,
      provider: a.provider || s.provider,
      effort,
      estTokens: Math.round((s.estTokens + briefTokens + attachTokens) * (EFFORT_SCALE[effort] || 1)),
    };
  });
  const perRoundTokens = steps.reduce((a, s) => a + s.estTokens, 0);
  return {
    recipeId: recipe.id,
    recipeName: recipe.name,
    roundCap: recipe.roundCap,
    steps,
    perRoundTokens,
    // Worst case: every allowed round runs in full.
    maxTokens: perRoundTokens * recipe.roundCap,
    lanesUsed: [...new Set(steps.map((s) => s.provider))],
    note: "Runs use your existing signed-in helpers — no per-run bill. This is a usage estimate, not a charge.",
  };
}
