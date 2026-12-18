// Disagreement view: surface ONLY where lanes actually conflict.
// Compares structured claims by topic across lanes; a topic is a
// disagreement only when two lanes state different stances on it.

export function findDisagreements(laneResults) {
  // Honesty rule (self-audit fix): lanes whose free text was never parsed
  // into claims (today: every live CLI lane) cannot evidence agreement.
  // Report them as unparsed instead of letting an empty claim set read
  // as consensus.
  const unparsed = laneResults.filter((l) => !Array.isArray(l.claims)).map((l) => l.provider);
  const byTopic = new Map();
  for (const lane of laneResults) {
    for (const claim of lane.claims || []) {
      if (!byTopic.has(claim.topic)) byTopic.set(claim.topic, []);
      byTopic.get(claim.topic).push({
        provider: lane.provider,
        role: lane.role,
        stance: claim.stance,
        detail: claim.detail,
      });
    }
  }
  const disagreements = [];
  const agreements = [];
  for (const [topic, entries] of byTopic.entries()) {
    const stances = new Set(entries.map((e) => e.stance));
    if (entries.length > 1 && stances.size > 1) disagreements.push({ topic, positions: entries });
    else if (entries.length > 1) agreements.push({ topic, stance: entries[0].stance, providers: entries.map((e) => e.provider) });
  }
  return { disagreements, agreements, unparsedProviders: [...new Set(unparsed)] };
}
