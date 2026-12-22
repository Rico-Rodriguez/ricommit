// Claims extraction for live free-text lanes.
// The CLI backend asks every lane to end its answer with a claims block:
//   CLAIMS:
//   - topic | stance | short detail
// parseClaims returns { text, claims } where claims is an ARRAY when a
// block was present and parsed (empty array = the lane explicitly had
// no claims), or NULL when no usable block exists — null keeps the
// honesty contract: unparsed lanes are reported as unparsed, never as
// "no disagreement".
//
// Self-audit fix (Dec 18, 2026, round 4): the block must be TERMINAL —
// a "CLAIMS:" header that appears mid-answer with prose after it is
// content under review, not the lane's claims. The old first-match
// regex let a brief or a prior helper's output inject "\nCLAIMS: none"
// and silently truncate the answer and hide the lane from the
// disagreement view. Now only a block that runs to the end of the
// answer counts; anything malformed inside it makes the lane unparsed
// (null), never silently dropped.
const MAX_CLAIMS = 5;
const MAX_TOPIC_CHARS = 120;
const MAX_STANCE_CHARS = 80;

export function parseClaims(raw) {
  // Line endings are normalized first (Astra audit fix, Dec 21, 2026):
  // a capture file written on Windows carries \r\n, and the retained
  // \r made the terminal-block header unrecognizable — the lane read
  // as unparsed even though its claims block was well-formed.
  const text = String(raw || "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  // Find the LAST line that opens a claims block. Only that candidate
  // can be the lane's real block; earlier ones are quoted content.
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^CLAIMS:[ \t]*(none\.?)?[ \t]*$/i.test(lines[i])) start = i;
  }
  if (start === -1) return { text: text.trim(), claims: null };
  const header = lines[start];
  const body = lines.slice(0, start).join("\n").trim();
  const rest = lines.slice(start + 1).join("\n").trim();
  // "CLAIMS: none" — the none must be the whole story: header carries
  // it and nothing but blank lines may follow.
  if (/none/i.test(header)) {
    if (rest === "") return { text: body, claims: [] };
    return { text: text.trim(), claims: null };
  }
  if (/^none\.?$/i.test(rest)) return { text: body, claims: [] };
  if (rest === "") return { text: text.trim(), claims: null };
  const claims = [];
  for (const line of rest.split("\n")) {
    const t = line.trim();
    if (t === "") continue;
    // Web-chat helpers (Reddit-check run, Dec 19, 2026) naturally emit
    // plain "topic | stance" lines without the "- " bullet, with blank
    // lines between them, and stances longer than a few words. All
    // three real lanes were unparsed for exactly those deviations.
    // Accept the plain form; a line with no "|" is still junk.
    const mm = t.match(/^(?:[-*]\s*)?([^|]+)\|([^|]+)\|?(.*)$/);
    if (!mm) return { text: text.trim(), claims: null }; // junk after the header = not a clean block
    const topic = mm[1].trim().toLowerCase();
    const stance = mm[2].trim().toLowerCase();
    const detail = (mm[3] || "").trim().slice(0, 200);
    if (!topic || !stance || topic.length > MAX_TOPIC_CHARS || stance.length > MAX_STANCE_CHARS) {
      return { text: text.trim(), claims: null };
    }
    claims.push({ topic, stance, detail });
    if (claims.length > MAX_CLAIMS) return { text: text.trim(), claims: null };
  }
  if (!claims.length) return { text: text.trim(), claims: null };
  return { text: body, claims };
}

export const CLAIMS_INSTRUCTION = `

End your answer with a claims block in EXACTLY this format (these exact lines, nothing after them):
CLAIMS:
- <topic> | <your stance in 1-3 words> | <one short supporting detail>
One line per claim, at most 5. If you genuinely have no definite claims, write a single line: CLAIMS: none`;
