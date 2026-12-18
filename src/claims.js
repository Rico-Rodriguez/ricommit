// Claims extraction for live free-text lanes.
// The CLI backend asks every lane to end its answer with a claims block:
//   CLAIMS:
//   - topic | stance | short detail
// parseClaims returns { text, claims } where claims is an ARRAY when a
// block was present and parsed (empty array = the lane explicitly had
// no claims), or NULL when no usable block exists — null keeps the
// honesty contract: unparsed lanes are reported as unparsed, never as
// "no disagreement".
export function parseClaims(raw) {
  const text = String(raw || "");
  const m = text.match(/\nCLAIMS:[ \t]*(none\.?)?[ \t]*\n?([\s\S]*)$/i) || text.match(/^CLAIMS:[ \t]*(none\.?)?[ \t]*\n?([\s\S]*)$/i);
  if (!m) return { text: text.trim(), claims: null };
  if (m[1]) return { text: text.slice(0, m.index).trim(), claims: [] };
  const block = (m[2] || "").trim();
  const body = text.slice(0, m.index).trim();
  if (/^none\.?$/i.test(block)) return { text: body, claims: [] };
  const claims = [];
  for (const line of block.split("\n")) {
    const mm = line.match(/^[-*]\s*([^|]+)\|([^|]+)\|?(.*)$/);
    if (!mm) continue;
    const topic = mm[1].trim().toLowerCase();
    const stance = mm[2].trim().toLowerCase();
    if (topic && stance) claims.push({ topic, stance, detail: (mm[3] || "").trim().slice(0, 200) });
  }
  if (!claims.length) return { text: text.trim(), claims: null };
  return { text: body, claims };
}

export const CLAIMS_INSTRUCTION = `

End your answer with a claims block in EXACTLY this format (these exact lines, nothing after them):
CLAIMS:
- <topic> | <your stance in 1-3 words> | <one short supporting detail>
One line per claim, at most 5. If you genuinely have no definite claims, write a single line: CLAIMS: none`;
