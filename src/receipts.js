// Delivery receipts — the text protocol (Dec 19, 2026).
//
// Why this exists: the Reddit-check run (verdict 3) found the product's
// worst failure — evidence silently not arriving. A helper that got
// half a file answered anyway, and the run looked fine. The fix named
// by that run's judge, and re-chosen by the what's-next loop the same
// day, is a receipt that lives purely in the text of the conversation:
// no screen-scraping, no site integration, nothing that breaks when a
// chat page is redesigned.
//
// How it works:
// - Every lane of an approved plan gets a check token, derived from
//   the plan's manifest hash and the step id — so the token is bound
//   to the exact approved job and cannot be reused across plans.
// - The lane's packet instructs the helper to OPEN its answer with a
//   RECEIPT line: the token, plus the last line of the evidence,
//   copied exactly. The last line can only be echoed by a helper that
//   actually received the evidence to its end.
// - record-lane (and the engine, on approved runs) verifies the line
//   before the lane counts. A missing or wrong receipt refuses the
//   lane, loudly, naming it. The run never silently degrades to
//   "two of three answered."
//
// Scope, stated honestly: the receipt covers the plan's DECLARED
// evidence (its attachments, or the brief when there are none). Files
// a host adds mid-run (lane outputs passed to a judge, say) are not in
// the plan, so they ride on the delivery-check paragraph instead — see
// AGENT_GUIDE.md. And an echo proves arrival, not understanding; a
// helper can repeat a last line it barely read. The tail check makes
// shallow echoing harder, not impossible.
import { createHash } from "node:crypto";

export function lastNonEmptyLine(text, cap = 200) {
  const lines = String(text || "").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = lines[i].trim();
    if (t) return t.slice(0, cap);
  }
  return null;
}

// The evidence tail a lane must echo: the last line of the last
// attachment that actually carries content; the brief's last line
// when the plan has no content-bearing attachment.
export function receiptTailFor(canonical) {
  const atts = (canonical && canonical.attachments) || [];
  for (let i = atts.length - 1; i >= 0; i--) {
    if (atts[i].sentChars > 0 && atts[i].tailLine) {
      return { tail: atts[i].tailLine, sourceName: atts[i].name };
    }
  }
  return { tail: lastNonEmptyLine(canonical && canonical.brief), sourceName: "the brief" };
}

export function receiptToken(manifestHash, stepId) {
  return createHash("sha256").update(`${manifestHash}:${stepId}`).digest("hex").slice(0, 10);
}

export function receiptFor(canonical, manifestHash, stepId) {
  const { tail, sourceName } = receiptTailFor(canonical);
  return { token: receiptToken(manifestHash, stepId), tail, sourceName };
}

// The packet text. The host pastes this into every lane's packet with
// that lane's token from the plan output.
export function receiptInstruction({ token, sourceName }) {
  return `\n\nRECEIPT (required): begin your answer with this exact first line:\nRECEIPT ${token} | <the last line of ${sourceName}, copied exactly, character for character>\nIf you did not receive ${sourceName} in full, begin with "CAPTURE UNAVAILABLE:" and say what is missing instead — do not guess the line.`;
}

function normalize(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

// The receipt line is transport proof, not content: once verified it
// is stripped from the stored answer, the same way the CLAIMS block
// is lifted out by parseClaims. Later lanes never see it in a prior
// lane's output, and the record reads as the helper's answer alone.
export function stripReceipt(text, token) {
  return String(text || "")
    .split("\n")
    .filter((l) => !(l.includes(token) && /^\s*RECEIPT\b/i.test(l)))
    .join("\n")
    .trim();
}

// Verify a lane's answer. The receipt line must carry BOTH the lane's
// token and the evidence tail (whitespace-normalized; the wording of
// the line around them is the helper's own). When the plan predates
// stored tails (tail === null), the token alone is checked.
export function checkReceipt(text, { token, tail }) {
  const lines = String(text || "").split("\n").map(normalize).filter(Boolean);
  const withToken = lines.filter((l) => l.includes(token));
  if (!withToken.length) {
    return { ok: false, reason: `no line of the answer carries the receipt token ${token}` };
  }
  if (tail == null) return { ok: true };
  const want = normalize(tail);
  if (!withToken.some((l) => l.includes(want))) {
    return { ok: false, reason: "the receipt line does not end with the last line of the evidence — the helper may not have received it in full" };
  }
  return { ok: true };
}
