// Simulated lanes. Used only when no live T3 Code connection is verified.
// Clearly labeled everywhere in the UI. Each simulated helper has a distinct
// point of view, expressed as structured claims, so the disagreement view is
// computed from real differing stances — not staged text.

const PERSONAS = {
  claude: {
    name: "Claude",
    claims: [
      { topic: "Approach", stance: "Start small, then expand", detail: "Prove the core idea with the smallest useful version before committing more time or money." },
      { topic: "Timeline", stance: "Phased, with checkpoints", detail: "Break it into stages with a clear go / no-go check at each stage." },
      { topic: "Biggest risk", stance: "Doing too much at once", detail: "Scope creep is the most common way this kind of effort stalls." },
      { topic: "Cost", stance: "Keep early spend near zero", detail: "Validate first; spend only once the direction is proven." },
    ],
  },
  gemini: {
    name: "Gemini",
    claims: [
      { topic: "Approach", stance: "Move fast with one bold version", detail: "A complete first version, even if rough, teaches more than a cautious partial one." },
      { topic: "Timeline", stance: "One push, short deadline", detail: "Compress the timeline; momentum matters more than polish at this stage." },
      { topic: "Biggest risk", stance: "Moving too slowly", detail: "The bigger danger is hesitation — the window and the motivation both fade." },
      { topic: "Cost", stance: "Spend a little to learn a lot", detail: "A modest early budget buys information that free guessing cannot." },
    ],
  },
  codex: {
    name: "Codex",
    claims: [
      { topic: "Approach", stance: "Automate the repeatable parts first", detail: "Identify anything that will be done more than twice and systematize it before scaling effort." },
      { topic: "Timeline", stance: "Phased, with checkpoints", detail: "Break it into stages with a clear go / no-go check at each stage." },
      { topic: "Biggest risk", stance: "Doing too much at once", detail: "Scope creep is the most common way this kind of effort stalls." },
      { topic: "Cost", stance: "Keep early spend near zero", detail: "Validate first; spend only once the direction is proven." },
    ],
  },
};

function briefAngle(brief) {
  const b = (brief || "").trim();
  if (!b) return "your brief";
  return b.length > 90 ? b.slice(0, 90) + "…" : b;
}

export function simulatedLaneRun({ provider, role, prompt, brief, step }) {
  const persona = PERSONAS[provider] || PERSONAS.claude;
  const angle = briefAngle(brief);
  let text;
  if (step?.synthesis) {
    text = `Synthesis for "${angle}": The helpers agree on phasing the timeline with checkpoints and keeping early spend near zero. They disagree on approach (start small vs. one bold version) and on the biggest risk. Recommendation: start with the smallest useful version, set one checkpoint date, and treat speed as the thing to watch — you get Claude's safety without Gemini's feared stall.`;
  } else if (step?.critique) {
    text = `Critique of the draft for "${angle}": The draft is clear but optimistic. It understates the timeline risk, spends its strongest point too late, and never says what happens if the first attempt fails. Tighten the opening, add a fallback, and cut anything that does not support the main recommendation.`;
  } else {
    text = `${persona.name} — ${role} for "${angle}": ${persona.claims.map((c) => `${c.topic}: ${c.stance}. ${c.detail}`).join(" ")}`;
  }
  return {
    provider,
    role,
    text,
    claims: step?.synthesis || step?.critique ? [] : persona.claims,
    tokensUsed: step?.estTokens || 1500,
    simulated: true,
  };
}
