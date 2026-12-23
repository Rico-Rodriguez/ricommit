// Portable decision receipts (RECEIPT-SPEC.md, Dec 22, 2026).
//
// The decision log already holds the full chain and src/report.js
// already renders it as a review record. A receipt is the envelope
// around that record for when it LEAVES the owner's machine: a stable
// identity, a content hash, a chosen share level (redaction control),
// an optional chain link to the decision it continues, and a
// machine-readable twin another agent can ingest.
//
// Honesty rules, same as the report renderer:
// - The hash proves a receipt's contents match the payload it was
//   rendered from (and, when checked against the local log, that the
//   payload is exactly what the stored entry produces at that share
//   level). It does NOT prove the entry was never edited before
//   rendering. Receipt copy says "matches the record on the owner's
//   machine", never "verified" or "certified".
// - Withheld material is named, not silently absent: every receipt
//   below full states its share level and what it withholds.
// - Receipt format v2 (Dec 22, 2026, after the Helperpass red-team
//   loop run against the product itself): the hash binds the envelope
//   fields (version, kind, decision id, date, share level, chain link)
//   together with the payload. In v1 the hash covered the payload
//   only, so the share level or chain link on a receipt could be
//   altered without failing verification. v1 receipts still verify
//   under the legacy rule so receipts already shared keep working.
import { createHash } from "node:crypto";
import { escapeHtml } from "./report.js";

export const SHARE_LEVELS = ["full", "summary", "minimal"];

// Deterministic JSON: object keys sorted at every depth, so the same
// logical payload hashes identically regardless of key order.
export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = canonicalize(value[k]);
    return out;
  }
  return value;
}

export function payloadHash(payload) {
  return createHash("sha256").update(JSON.stringify(canonicalize(payload)), "utf8").digest("hex");
}

// The v2 receipt hash: the envelope fields are hashed together with
// the payload, so changing the claimed share level, the decision id,
// the date, or the chain link on a receipt breaks its hash exactly
// like changing a word of the contents does.
export function receiptHash(fields, payload) {
  return payloadHash({
    receiptVersion: fields.receiptVersion,
    kind: fields.kind,
    decisionId: fields.decisionId,
    date: fields.date,
    share: fields.share,
    chainedFrom: fields.chainedFrom ?? null,
    payload,
  });
}

function firstLine(text) {
  return String(text || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
}

function firstParagraph(md) {
  const text = String(md || "").split(/\n\s*\n/).map((p) => p.trim()).find(Boolean) || "";
  return text.replace(/^#{1,4}\s+/, "").replace(/\*\*/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}

// The share-level filter. Render-time only, the log entry is never
// modified. `full` returns the entry as stored; `summary` keeps the
// decision and its shape but withholds positions and brief detail;
// `minimal` keeps only proof that a decision happened and what it was.
export function filterByShare(entry, share) {
  if (!SHARE_LEVELS.includes(share)) throw new Error(`Unknown share level "${share}" (use full, summary, or minimal).`);
  if (share === "full") return JSON.parse(JSON.stringify(entry));
  const base = {
    id: entry.id,
    date: entry.date,
    recipeName: entry.recipeName || null,
    disagreementCount: entry.disagreementCount || 0,
    finalCall: entry.finalCall || firstParagraph(entry.synthesis),
    outcome: entry.outcome || "",
    ...(entry.status ? { status: entry.status } : {}),
  };
  if (share === "minimal") return base;
  return {
    ...base,
    briefFirstLine: firstLine(entry.brief),
    synthesis: entry.synthesis || "",
    consent: entry.consent || null,
    planId: entry.planId || null,
    manifestHash: entry.manifestHash || null,
    lanes: (entry.approvedLanes || []).map((l) => ({ duty: l.duty || l.stepId || null, provider: l.provider || null, door: l.door || null })),
    recommendations: (entry.recommendations || []).map((r) => ({ provider: r.provider || null, role: r.role || null })),
    disagreementTopics: (entry.disagreementDetail || []).map((d) => ({ topic: d.topic, resolved: !!d.resolved, positions: (d.positions || []).length })),
    agreementTopics: (entry.agreementDetail || []).map((a) => ({ topic: a.topic, providers: (a.positions || []).map((p) => p.provider) })),
    attachments: (entry.attachments || []).map((a) => ({ name: a.name, kind: a.kind })),
    unparsedCount: (entry.unparsedLanes || []).length,
  };
}

const WITHHELD = {
  summary: "Share level: summary, helper positions, stance detail, and the brief beyond its first line are withheld.",
  minimal: "Share level: minimal, everything except the decision, its outcome, and the disagreement count is withheld.",
};

// entry: the stored decision-log entry. opts: {share, chainedFrom:
// {id, finalCall} | null}. Returns {envelope, payload}, the receipt
// object that receipt.json carries verbatim.
export function buildReceipt(entry, { share = "summary", chainedFrom = null } = {}) {
  const payload = filterByShare(entry, share);
  const fields = {
    receiptVersion: 2,
    kind: "helperpass-decision-receipt",
    decisionId: entry.id,
    date: entry.date,
    share,
    ...(chainedFrom ? { chainedFrom: { id: chainedFrom.id, finalCall: firstLine(chainedFrom.finalCall || firstParagraph(chainedFrom.synthesis)) } } : {}),
  };
  const envelope = { ...fields, hash: receiptHash(fields, payload) };
  return { envelope, payload };
}

function fmtDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso || "") : d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function gapsFor(payload, share) {
  const gaps = [];
  if (share === "full") {
    if (!payload.consent) gaps.push("No recorded consent for this run, the approval words are not in the log.");
    if (payload.status && payload.status !== "completed") gaps.push(`Run status: ${payload.status} (not completed).`);
    if ((payload.unparsedLanes || []).length) gaps.push(`Claims could not be parsed from ${payload.unparsedLanes.length} lane(s), so agreement detection may be incomplete.`);
  } else if (share === "summary") {
    if (!payload.consent) gaps.push("No recorded consent for this run, the approval words are not in the log.");
    if (payload.status && payload.status !== "completed") gaps.push(`Run status: ${payload.status} (not completed).`);
    if (payload.unparsedCount) gaps.push(`Claims could not be parsed from ${payload.unparsedCount} lane(s), so agreement detection may be incomplete.`);
  }
  gaps.push("Lanes driven by hand (web chats, app windows) are attested by the host agent, not independently witnessed.");
  gaps.push("The hash ties this receipt to the record on the owner's machine as it stood at render time, and it covers the share level and the chain link as well as the contents. Checking it shows consistency with that record. It does not prove the record was never edited before rendering, and it does not prove who authored the record.");
  return gaps;
}

// ---------- Markdown ----------
export function renderReceiptMarkdown(receipt) {
  const { envelope, payload } = receipt;
  const md = [];
  md.push(`# Decision receipt, ${payload.recipeName || "Helperpass run"}`);
  md.push("");
  md.push(`**Decision:** ${envelope.decisionId} · **When:** ${fmtDate(envelope.date)}`);
  md.push(`**Hash:** sha256:${envelope.hash.slice(0, 16)}… (full hash in the JSON twin)`);
  if (envelope.chainedFrom) md.push(`**Continues:** decision ${String(envelope.chainedFrom.id).slice(0, 8)}, ${envelope.chainedFrom.finalCall}`);
  if (WITHHELD[envelope.share]) md.push(`**${WITHHELD[envelope.share]}**`);
  md.push("");
  if (envelope.share === "full") {
    md.push(`**The question:** ${payload.brief || ""}`);
    md.push("");
    md.push(payload.consent ? `**Approved:** "${payload.consent}"` : `**Approved:** not recorded (see Gaps).`);
    const lanes = payload.approvedLanes || [];
    if (lanes.length) { md.push(""); md.push("## The team"); for (const l of lanes) md.push(`- ${l.duty || l.stepId}, ${l.provider}${l.door ? ` (${l.door})` : ""}`); }
    if ((payload.recommendations || []).length) { md.push(""); md.push("## What each helper concluded"); for (const r of payload.recommendations) md.push(`- **${r.role}** (${r.provider}): ${r.summary}`); }
    if ((payload.disagreementDetail || []).length) {
      md.push(""); md.push("## Where they split");
      for (const d of payload.disagreementDetail) { md.push(`- **${d.topic}**${d.resolved ? " (later resolved)" : ""}`); for (const p of d.positions || []) md.push(`  - ${p.provider}, ${p.stance}: ${p.detail}`); }
    } else if (payload.disagreementCount) { md.push(""); md.push("## Where they split"); md.push(`${payload.disagreementCount} disagreement(s) were recorded; per-position detail was not kept for this entry.`); }
    if ((payload.agreementDetail || []).length) { md.push(""); md.push("## Where they agreed"); for (const a of payload.agreementDetail) md.push(`- **${a.topic}**, ${(a.positions || []).map((p) => `${p.provider}: ${p.stance}`).join("; ")}`); }
    if ((payload.attachments || []).length) { md.push(""); md.push("## Evidence the helpers saw"); for (const a of payload.attachments) md.push(`- ${a.name} (${a.kind})`); }
  } else if (envelope.share === "summary") {
    md.push(`**The question (first line):** ${payload.briefFirstLine}`);
    md.push("");
    md.push(payload.consent ? `**Approved:** "${payload.consent}"` : `**Approved:** not recorded (see Gaps).`);
    if (payload.lanes.length) { md.push(""); md.push("## The team"); for (const l of payload.lanes) md.push(`- ${l.duty || "lane"}, ${l.provider}${l.door ? ` (${l.door})` : ""}`); }
    if (payload.recommendations.length) { md.push(""); md.push("## Who was asked"); for (const r of payload.recommendations) md.push(`- **${r.role || "helper"}** (${r.provider || "unknown"}), position withheld at this share level`); }
    if (payload.disagreementTopics.length) { md.push(""); md.push("## Where they split (topics only)"); for (const d of payload.disagreementTopics) md.push(`- **${d.topic}**, ${d.positions} position(s)${d.resolved ? ", later resolved" : ""}; stances withheld at this share level`); }
    if (payload.agreementTopics.length) { md.push(""); md.push("## Where they agreed (topics only)"); for (const a of payload.agreementTopics) md.push(`- **${a.topic}**, ${a.providers.join(", ")}`); }
    if (payload.attachments.length) { md.push(""); md.push("## Evidence the helpers saw"); for (const a of payload.attachments) md.push(`- ${a.name} (${a.kind})`); }
    if (payload.synthesis) { md.push(""); md.push("## Synthesis"); md.push(payload.synthesis); }
  }
  md.push("");
  md.push("## The final call");
  md.push(payload.finalCall || "(no final call recorded)");
  if (payload.outcome) { md.push(""); md.push("## Outcome"); md.push(payload.outcome); }
  md.push("");
  md.push("## Gaps & limits");
  for (const g of gapsFor(payload, envelope.share)) md.push(`- ${g}`);
  md.push("");
  md.push("---");
  md.push(`Generated by Helperpass · decision ${envelope.decisionId} · sha256:${envelope.hash.slice(0, 16)}…`);
  return md.join("\n") + "\n";
}

// ---------- HTML (self-contained; the JSON twin rides inside) ----------
export function renderReceiptHtml(receipt) {
  const { envelope, payload } = receipt;
  const json = JSON.stringify(receipt, null, 2).replace(/</g, "\\u003c");
  const gaps = gapsFor(payload, envelope.share).map((g) => `<li>${escapeHtml(g)}</li>`).join("\n");
  let body = "";
  if (envelope.share === "full") {
    body += `<p class="question">${escapeHtml(payload.brief || "")}</p>`;
    body += payload.consent ? `<h2>Approved</h2><p>&ldquo;${escapeHtml(payload.consent)}&rdquo;</p>` : `<h2>Approved</h2><p>Not recorded, see Gaps &amp; limits.</p>`;
    if ((payload.recommendations || []).length) body += `<h2>What each helper concluded</h2><ul>${payload.recommendations.map((r) => `<li><strong>${escapeHtml(r.role)}</strong> <span class="prov">${escapeHtml(r.provider)}</span><br>${escapeHtml(r.summary)}</li>`).join("")}</ul>`;
    if ((payload.disagreementDetail || []).length) body += `<h2>Where they split</h2>` + payload.disagreementDetail.map((d) => `<div class="split"><strong>${escapeHtml(d.topic)}</strong>${d.resolved ? ' <span class="ok">(later resolved)</span>' : ""}<ul>${(d.positions || []).map((p) => `<li><span class="prov">${escapeHtml(p.provider)}</span>, ${escapeHtml(p.stance)}: ${escapeHtml(p.detail)}</li>`).join("")}</ul></div>`).join("\n");
  } else if (envelope.share === "summary") {
    body += `<p class="question">${escapeHtml(payload.briefFirstLine)}</p>`;
    body += payload.consent ? `<h2>Approved</h2><p>&ldquo;${escapeHtml(payload.consent)}&rdquo;</p>` : `<h2>Approved</h2><p>Not recorded, see Gaps &amp; limits.</p>`;
    if (payload.recommendations.length) body += `<h2>Who was asked</h2><ul>${payload.recommendations.map((r) => `<li><strong>${escapeHtml(r.role || "helper")}</strong> <span class="prov">${escapeHtml(r.provider || "unknown")}</span>, position withheld at this share level</li>`).join("")}</ul>`;
    if (payload.disagreementTopics.length) body += `<h2>Where they split (topics only)</h2>` + payload.disagreementTopics.map((d) => `<div class="split"><strong>${escapeHtml(d.topic)}</strong>, ${d.positions} position(s)${d.resolved ? ", later resolved" : ""}; stances withheld</div>`).join("\n");
    if (payload.synthesis) body += `<h2>Synthesis</h2><div class="verdict">${escapeHtml(payload.synthesis)}</div>`;
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Decision receipt, ${escapeHtml(payload.recipeName || "Helperpass run")}</title>
<style>
  :root { --paper:#FBF9F3; --card:#FFFDF8; --ink:#1D1A15; --faint:#6D665B; --red:#BC2A1B; --blue:#1F3A7D; --line:#E3DCCB; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font:16px/1.55 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 32px 20px 56px; }
  .brand { font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--red); font-weight: 700; }
  h1 { font-size: 28px; line-height: 1.2; margin: 6px 0 4px; }
  .meta { color: var(--faint); font-size: 13px; margin-bottom: 20px; word-break: break-all; }
  .question { background: var(--card); border:1px solid var(--line); border-left: 4px solid var(--blue); padding: 14px 16px; font-size: 18px; margin: 0 0 20px; }
  h2 { font-size: 15px; letter-spacing: .06em; text-transform: uppercase; margin: 28px 0 8px; }
  ul { margin: 6px 0; padding-left: 20px; } li { margin: 6px 0; }
  .prov { color: var(--faint); font-size: 13px; }
  .verdict { background: var(--card); border: 1px solid var(--line); border-left: 4px solid var(--red); padding: 6px 16px; }
  .split { background: var(--card); border: 1px solid var(--line); padding: 10px 14px; margin: 8px 0; }
  .ok { color: #2E6B34; }
  .gaps { color: var(--faint); font-size: 14px; }
  footer { margin-top: 36px; border-top: 1px solid var(--line); padding-top: 10px; color: var(--faint); font-size: 12px; word-break: break-all; }
  @media print { body { background: #fff; } main { padding: 0; } }
</style>
<script type="application/json" id="decision-receipt">${json}</script>
</head>
<body>
<main>
  <div class="brand">Helperpass · Decision receipt</div>
  <h1>${escapeHtml(payload.recipeName || "Helperpass run")}</h1>
  <div class="meta">${escapeHtml(fmtDate(envelope.date))} · Decision ${escapeHtml(envelope.decisionId)} · sha256:${escapeHtml(envelope.hash.slice(0, 16))}…</div>
  ${WITHHELD[envelope.share] ? `<p class="meta">${escapeHtml(WITHHELD[envelope.share])}</p>` : ""}
  ${envelope.chainedFrom ? `<p class="meta">Continues decision ${escapeHtml(String(envelope.chainedFrom.id).slice(0, 8))}, ${escapeHtml(envelope.chainedFrom.finalCall)}</p>` : ""}
  ${body}
  <h2>The final call</h2>
  <div class="verdict"><p>${escapeHtml(payload.finalCall || "(no final call recorded)")}</p></div>
  ${payload.outcome ? `<h2>Outcome</h2><p>${escapeHtml(payload.outcome)}</p>` : ""}
  <h2>Gaps &amp; limits</h2>
  <ul class="gaps">${gaps}</ul>
  <footer>Generated by Helperpass · decision ${escapeHtml(envelope.decisionId)} · sha256 ${escapeHtml(envelope.hash)}</footer>
</main>
</body>
</html>
`;
}

// Verify a parsed receipt object. `logEntry` is the stored entry for
// the same decision id when the caller has the local log. Returns
// "both" | "self" | "log" | "none" per RECEIPT-SPEC.md §6: self = the
// payload hashes to the envelope hash; log = re-deriving the payload
// from the stored entry at the same share level hashes identically.
export function verifyReceipt(receipt, logEntry = null) {
  if (!receipt || !receipt.envelope || !receipt.payload) return "none";
  const env = receipt.envelope;
  const v2 = (env.receiptVersion || 1) >= 2;
  // v2: the hash binds the envelope fields to the payload. v1
  // (legacy): the hash covered the payload alone.
  const hashOf = (fields, payload) => (v2 ? receiptHash(fields, payload) : payloadHash(payload));
  const selfOk = hashOf(env, receipt.payload) === env.hash;
  // A receipt whose contents do not hash to its own envelope is
  // internally broken: the answer is "none" even if the envelope hash
  // happens to match a real log entry, otherwise a tampered payload
  // could ride on a genuine hash.
  if (!selfOk) return "none";
  let logOk = false;
  if (logEntry) {
    try {
      const derived = filterByShare(logEntry, env.share);
      // The chain link lives only in the receipt, so the log-side
      // check takes it from the envelope under test; the decision id
      // and date come from the log entry itself, so an envelope that
      // re-points the receipt at another decision fails here.
      const fields = v2
        ? { receiptVersion: env.receiptVersion, kind: env.kind, decisionId: logEntry.id, date: logEntry.date, share: env.share, chainedFrom: env.chainedFrom }
        : env;
      logOk = hashOf(fields, derived) === env.hash;
    } catch { logOk = false; }
  }
  return logOk ? "both" : "self";
}
