// Model selection WITHOUT pinned versions. Labs ship new models weekly,
// so Ricommit never hard-codes a version string as the source of truth.
// Each duty picks an EFFORT (quick / balanced / deep); per helper that
// resolves to a capability CLASS, expressed the most durable way each
// vendor offers:
//
//   claude — vendor aliases (haiku / sonnet / opus). The CLI maintains
//            these; they always point at the current generation.
//   gemini — capability class ("flash" / "pro"), resolved against the
//            preference list below at run time. If the CLI rejects the
//            name, the backend retries once with NO model pin (the
//            provider default) and reports what actually ran.
//   codex  — no model pin at all. Effort maps to reasoning effort only;
//            the model follows the account's current default.
//
// The lane record stores the class and, when the backend reports it,
// the concrete model that ran — history stays truthful without the
// tier map rotting every time a lab ships a new version.
export const EFFORTS = ["quick", "balanced", "deep"];

export const TIER_CLASS = {
  claude: { quick: "haiku", balanced: "sonnet", deep: "opus" },
  gemini: { quick: "flash", balanced: "flash", deep: "pro" },
  codex: { quick: "default", balanced: "default", deep: "default" },
};

// Gemini class -> ordered candidate names, newest first. ONE place to
// update when Google ships; anything missing falls back to default.
export const GEMINI_CANDIDATES = {
  pro: ["gemini-3-pro", "gemini-2.5-pro"],
  flash: ["gemini-3-flash", "gemini-2.5-flash"],
};

export const REASONING_EFFORT = { quick: "low", balanced: "medium", deep: "high" };

// Returns { class, model } — model is the name to request, or null for
// "provider default, don't pin anything".
export function candidatesFor(provider, effort) {
  const { class: cls } = modelFor(provider, effort);
  if (provider === "gemini") return GEMINI_CANDIDATES[cls] || [];
  const m = modelFor(provider, effort).model;
  return m ? [m] : [];
}
export function modelFor(provider, effort) {
  const cls = (TIER_CLASS[provider] || {})[effort] || "default";
  if (provider === "claude") return { class: cls, model: cls }; // alias IS the request
  if (provider === "gemini") {
    const list = GEMINI_CANDIDATES[cls] || [];
    return { class: cls, model: list[0] || null };
  }
  return { class: cls, model: null }; // codex and anything new: never pin
}
export function classLabel(provider, effort) {
  const { class: cls } = modelFor(provider, effort);
  return cls === "default" ? "provider default" : `${cls} class`;
}
