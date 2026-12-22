// Disagreement detection over structured claims.
// Positions are counted PER LANE (a lane agreeing with itself is not
// consensus), rounds are never pooled, and the report PRESERVES the
// round and step each position came from (round-3 audit fix: dropping
// the round made a resolved disagreement indistinguishable from a live
// one, and string keys corrupted topics containing "@@").
//
// Self-audit fixes (Dec 18, 2026, round 4):
// - Consensus requires at least two DISTINCT providers. One provider
//   staffed on two steps agreeing with itself is one opinion, not an
//   agreement, and is reported separately as same-provider echo.
// - Stances and topics are normalized before comparison (markdown
//   emphasis, trailing periods, extra whitespace, case), so "yes" vs
//   "yes." or "**agree**" no longer fake a disagreement.
// - A disagreement counts as resolved only when a later round's
//   agreement covers ALL the providers that disagreed; a topic dropped
//   by a lane is an abstention, not a resolution.
// - Unparsed lanes are reported with step and round (unparsedLanes),
//   not just as a deduplicated provider list.
function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/, "");
}

export function findDisagreements(laneResults) {
  const unparsedLanes = laneResults
    .filter((l) => !Array.isArray(l.claims))
    .map((l) => ({ stepId: l.stepId || null, round: l.round || 1, provider: l.provider }));
  const unparsed = unparsedLanes.map((l) => l.provider);
  // round -> topicKey -> laneKey -> position (one per lane: its LAST claim on the topic)
  const byRound = new Map();
  const topicDisplay = new Map();
  for (const lane of laneResults) {
    const round = lane.round || 1;
    const laneKey = `${lane.provider}:${lane.role}:${lane.stepId || ""}`;
    if (!byRound.has(round)) byRound.set(round, new Map());
    const byTopic = byRound.get(round);
    for (const claim of lane.claims || []) {
      const topicKey = normalize(claim.topic);
      if (!topicKey) continue;
      if (!topicDisplay.has(topicKey)) topicDisplay.set(topicKey, String(claim.topic).trim());
      if (!byTopic.has(topicKey)) byTopic.set(topicKey, new Map());
      byTopic.get(topicKey).set(laneKey, {
        provider: lane.provider, role: lane.role, stepId: lane.stepId || null,
        stance: normalize(claim.stance), detail: claim.detail,
      });
    }
  }
  const disagreements = [];
  const agreements = [];
  const sameProviderEchoes = [];
  for (const [round, byTopic] of [...byRound.entries()].sort((a, b) => a[0] - b[0])) {
    for (const [topicKey, lanes] of byTopic.entries()) {
      const entries = [...lanes.values()];
      if (entries.length < 2) continue;
      const topic = topicDisplay.get(topicKey);
      const stances = new Set(entries.map((e) => e.stance));
      const providers = [...new Set(entries.map((e) => e.provider))];
      if (stances.size > 1) {
        disagreements.push({ topic, round, positions: entries, providers });
      } else if (providers.length >= 2) {
        // Agreements carry their positions too (Astra audit fix,
        // Dec 21, 2026): the report renderer reads a.positions, and
        // without them "Where they agreed" rendered as a topic
        // followed by nothing.
        agreements.push({ topic, round, stance: entries[0].stance, positions: entries, providers });
      } else {
        // Same stance, but every position came from ONE provider
        // staffed on multiple steps: an echo, not a consensus.
        sameProviderEchoes.push({ topic, round, stance: entries[0].stance, positions: entries, providers });
      }
    }
  }
  // A disagreement is resolved only when a later round agrees on the
  // topic with every provider that took part in the disagreement.
  const maxRound = Math.max(1, ...byRound.keys());
  for (const d of disagreements) {
    const later = agreements.find(
      (a) => normalize(a.topic) === normalize(d.topic) && a.round > d.round
        && d.providers.every((p) => a.providers.includes(p)),
    );
    d.resolved = Boolean(later);
    d.current = d.round === maxRound && !d.resolved;
  }
  return { disagreements, agreements, sameProviderEchoes, unparsedProviders: [...new Set(unparsed)], unparsedLanes };
}
