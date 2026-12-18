// Disagreement detection over structured claims.
// Positions are counted PER LANE (a lane agreeing with itself is not
// consensus), rounds are never pooled, and the report PRESERVES the
// round and step each position came from (round-3 audit fix: dropping
// the round made a resolved disagreement indistinguishable from a live
// one, and string keys corrupted topics containing "@@").
export function findDisagreements(laneResults) {
  const unparsed = laneResults.filter((l) => !Array.isArray(l.claims)).map((l) => l.provider);
  // round -> topic -> laneKey -> position (one per lane: its LAST claim on the topic)
  const byRound = new Map();
  for (const lane of laneResults) {
    const round = lane.round || 1;
    const laneKey = `${lane.provider}:${lane.role}:${lane.stepId || ""}`;
    if (!byRound.has(round)) byRound.set(round, new Map());
    const byTopic = byRound.get(round);
    for (const claim of lane.claims || []) {
      if (!byTopic.has(claim.topic)) byTopic.set(claim.topic, new Map());
      byTopic.get(claim.topic).set(laneKey, { provider: lane.provider, role: lane.role, stepId: lane.stepId || null, stance: claim.stance, detail: claim.detail });
    }
  }
  const disagreements = [];
  const agreements = [];
  for (const [round, byTopic] of [...byRound.entries()].sort((a, b) => a[0] - b[0])) {
    for (const [topic, lanes] of byTopic.entries()) {
      const entries = [...lanes.values()];
      if (entries.length < 2) continue;
      const stances = new Set(entries.map((e) => e.stance));
      if (stances.size > 1) disagreements.push({ topic, round, positions: entries });
      else agreements.push({ topic, round, stance: entries[0].stance, providers: entries.map((e) => e.provider) });
    }
  }
  // A disagreement in an earlier round that a later round resolved is
  // marked resolved, so consumers do not mistake it for a live conflict.
  const maxRound = Math.max(1, ...byRound.keys());
  for (const d of disagreements) {
    const later = agreements.find((a) => a.topic === d.topic && a.round > d.round);
    d.resolved = Boolean(later);
    d.current = d.round === maxRound && !d.resolved;
  }
  return { disagreements, agreements, unparsedProviders: [...new Set(unparsed)] };
}
