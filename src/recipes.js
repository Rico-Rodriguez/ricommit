// Recipes as data. Each recipe defines lanes (which helper does which step),
// a hard round cap, and per-step usage estimates used by the quota preview.
// No coding language here on purpose: these are plain-English workflows.

export const PROVIDERS = {
  claude: { id: "claude", name: "Claude", cli: "claude", style: "Careful, structured, phased" },
  gemini: { id: "gemini", name: "Gemini", cli: "gemini", style: "Fast, broad, big-picture" },
  codex: { id: "codex", name: "Codex", cli: "codex", style: "Practical, automation-first" },
};

export const RECIPES = [
  {
    id: "second-opinion",
    name: "Second Opinion",
    tagline: "You have an answer. Get an independent one, then a merged call.",
    roundCap: 2,
    steps: [
      { id: "primary", provider: "claude", effort: "balanced", role: "Primary answer", estTokens: 2200,
        prompt: "Answer this brief directly and completely: {brief}" },
      { id: "second", provider: "gemini", effort: "balanced", role: "Independent second opinion", estTokens: 2200,
        prompt: "Without seeing any other answer, give your own independent take on: {brief}" },
      { id: "synthesis", provider: "claude", effort: "deep", role: "Synthesis", estTokens: 1800, synthesis: true,
        prompt: "Merge the two takes on '{brief}'. Take A (the primary answer): {primary}. Take B (the independent second opinion): {second}. Keep what they agree on, flag what they don't, and make one clear recommendation." },
    ],
  },
  {
    id: "draft-critique-revise",
    name: "Draft → Critique → Revise",
    tagline: "A first draft, a tough critique, and a stronger final version.",
    roundCap: 3,
    steps: [
      { id: "draft", provider: "claude", effort: "balanced", role: "Draft", estTokens: 2600,
        prompt: "Write a strong first draft for: {brief}" },
      { id: "critique", provider: "gemini", effort: "deep", role: "Critique", estTokens: 1600, critique: true,
        prompt: "Critique this draft hard: weak spots, missing pieces, anything unclear. The brief it had to serve: {brief}. Draft: {draft}" },
      { id: "revise", provider: "claude", effort: "balanced", role: "Revise", estTokens: 2600,
        prompt: "Revise the draft using the critique. Brief: {brief}. Draft: {draft}. Critique: {critique}" },
      { id: "synthesis", provider: "codex", effort: "deep", role: "Final polish check", estTokens: 1200, synthesis: true,
        prompt: "Check the revised draft for '{brief}' against the critique. Original draft: {draft}. Revised draft: {revise}. The critique it had to answer: {critique}. Confirm what was fixed and name anything still missing." },
    ],
  },
  {
    id: "research-second-synthesis",
    name: "Research → Second Opinion → Synthesis",
    tagline: "Gather the facts, challenge them, then get one clear summary.",
    roundCap: 3,
    steps: [
      { id: "research", provider: "gemini", effort: "balanced", role: "Research", estTokens: 3200,
        prompt: "Research this thoroughly and lay out the key facts, options, and trade-offs: {brief}" },
      { id: "second", provider: "claude", effort: "deep", role: "Second opinion on the research", estTokens: 2200,
        prompt: "Review this research on '{brief}' for gaps, weak claims, and missing angles: {previous}" },
      { id: "synthesis", provider: "claude", effort: "deep", role: "Synthesis", estTokens: 2000, synthesis: true,
        prompt: "Turn the research and the second opinion on '{brief}' into one clear, decision-ready summary. The research: {research}. The second opinion on it: {second}." },
    ],
  },
  {
    id: "red-team",
    name: "Red Team My Plan",
    tagline: "Two helpers try to break your plan before reality does.",
    roundCap: 2,
    steps: [
      { id: "attack-a", provider: "gemini", effort: "deep", role: "Red team — risks & failure modes", estTokens: 2000,
        prompt: "Attack this plan. Where does it fail, what's underestimated, what breaks first? Plan: {brief}" },
      { id: "attack-b", provider: "claude", effort: "deep", role: "Red team — assumptions check", estTokens: 2000,
        prompt: "Attack the assumptions behind this plan. What is being taken for granted? Plan: {brief}" },
      { id: "synthesis", provider: "codex", effort: "deep", role: "Synthesis — what to fix first", estTokens: 1600, synthesis: true,
        prompt: "From both attacks on '{brief}', list the fixes in priority order and say whether the plan survives. Attack A (risks and failure modes): {attack-a}. Attack B (assumptions check): {attack-b}." },
    ],
  },
  {
    id: "meeting-prep",
    name: "Meeting Prep",
    tagline: "Walk in ready: background, talking points, and likely questions.",
    roundCap: 2,
    steps: [
      { id: "background", provider: "gemini", effort: "quick", role: "Background brief", estTokens: 2400,
        prompt: "Prepare background for this meeting: context, the people/topic involved, what matters most. Meeting: {brief}" },
      { id: "points", provider: "claude", effort: "balanced", role: "Talking points & likely questions", estTokens: 2000,
        prompt: "From this background, write talking points and the tough questions likely to come up, with suggested answers. Meeting: {brief}. Background: {previous}" },
      { id: "synthesis", provider: "claude", effort: "balanced", role: "One-page prep sheet", estTokens: 1400, synthesis: true,
        prompt: "Condense the prep for '{brief}' into a one-page sheet: goal, 3 key points, questions to expect, questions to ask. The background brief: {background}. The talking points and likely questions: {points}." },
    ],
  },
];

export function getRecipe(id) {
  return RECIPES.find((r) => r.id === id) || null;
}

export function fillPrompt(template, brief, outputs, previous) {
  // Single-pass substitution (round-2 audit fix): the template is scanned
  // once; inserted text (brief, prior outputs) is NEVER rescanned, so
  // placeholders appearing inside user content or helper output stay
  // literal. Unknown placeholders are left untouched.
  // Self-audit fix (round 4): {previous} is the output of the step that
  // ran immediately before this one IN THE SAME ROUND, passed in
  // explicitly by the engine. Deriving it from Object.keys(outputs)
  // broke in round 2+: updating an existing key preserves insertion
  // order, so "last" stayed pinned to round 1's final step and later
  // rounds were fed a stale synthesis as their "previous".
  const ids = Object.keys(outputs);
  const prev = previous !== undefined ? previous : (ids.length ? outputs[ids[ids.length - 1]] : "");
  const map = { brief, previous: prev, ...outputs };
  return template.replace(/\{([A-Za-z0-9_-]+)\}/g, (m, k) => (k in map ? String(map[k]) : m));
}

// Minimum packet contents per duty (audit backlog): packet slicing is
// the host's editorial act, so the floor is written down. A lane's
// packet must contain AT LEAST this; the host may add, never subtract.
export const PACKET_MINIMUMS = {
  primary: ["brief"],
  second: ["brief"], // independence is the point: never the primary's take
  synthesis: ["brief", "all prior outputs"],
  draft: ["brief", "attachments the brief references"],
  critique: ["brief", "the full draft"],
  revise: ["brief", "the full draft", "the full critique"],
  research: ["brief"],
  "attack-a": ["brief", "the plan itself, in full"],
  "attack-b": ["brief", "the plan itself, in full"],
  background: ["brief"],
  points: ["brief", "the background brief"],
};
export function packetMinimum(stepId) {
  return PACKET_MINIMUMS[stepId] || ["brief"];
}
