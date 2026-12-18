// Disagreement detection over structured claims.
// Round-2 audit fixes: positions are counted PER LANE (a lane agreeing
// with itself is not consensus; a lane contradicting itself is not an
// inter-helper conflict), and rounds are never pooled (a helper refining
// its stance in round 2 is iteration, not disagreement).
export function findDisagreements(laneResults) {
  const unparsed = laneResults.filter((l) => !Array.isArray(l.claims)).map((l) => l.provider);
  // topic+round -> Map(laneKey -> position) — one position per lane: its LAST claim on the topic.
  const groups = new Map();
  for (const lane of laneResults) {
    const laneKey = `${lane.provider}:${lane.role}:${lane.stepId || ""}`;
    for (const claim of lane.claims || []) {
      const gk = `${claim.topic}@@${lane.round || 1}`;
      if (!groups.has(gk)) groups.set(gk, new Map());
      groups.get(gk).set(laneKey, { provider: lane.provider, role: lane.role, stance: claim.stance, detail: claim.detail });
    }
  }
  const disagreements = [];
  const agreements = [];
  for (const [gk, lanes] of groups.entries()) {
    const topic = gk.split("@@")[0];
    const entries = [...lanes.values()];
    if (entries.length < 2) continue; // a single lane is neither consensus nor conflict
    const stances = new Set(entries.map((e) => e.stance));
    if (stances.size > 1) disagreements.push({ topic, positions: entries });
    else agreements.push({ topic, stance: entries[0].stance, providers: entries.map((e) => e.provider) });
  }
  return { disagreements, agreements, unparsedProviders: [...new Set(unparsed)] };
}
