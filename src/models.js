// Model tiers: users and agents pick an EFFORT per duty in plain words
// (quick / balanced / deep). The tier map turns that into a concrete
// model per helper. One place to update when models change.
export const EFFORTS = ["quick", "balanced", "deep"];
export const MODEL_TIERS = {
  claude: { quick: "claude-haiku-4-5", balanced: "claude-sonnet-4-5", deep: "claude-opus-4-5" },
  gemini: { quick: "gemini-2.5-flash", balanced: "gemini-2.5-flash", deep: "gemini-2.5-pro" },
  codex: { quick: "gpt-5-mini", balanced: "gpt-5", deep: "gpt-5" },
};
// Reasoning effort passed to CLIs that support it (codex). Others map
// effort to model choice only — the adapter degrades honestly.
export const REASONING_EFFORT = { quick: "low", balanced: "medium", deep: "high" };
export function modelFor(provider, effort) {
  const tiers = MODEL_TIERS[provider];
  if (!tiers) return null;
  return tiers[effort] || tiers.balanced;
}
