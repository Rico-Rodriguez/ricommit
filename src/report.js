// The review record: one shareable page per run.
//
// The feasibility red team (Dec 18, 2026) found Ricommit's output was
// invisible — a JSON log on the owner's machine that nobody else ever
// sees, while the method itself spreads by word of mouth. The judge's
// single recommended change: make a one-page review record the main
// output, ready to drop into a pull request or a chat. This module
// renders that page from a decision-log entry, in Markdown and in a
// self-contained HTML file (no external assets, prints cleanly).
//
// Honesty rules baked into the page:
// - Everything interpolated is escaped — the brief and the helpers'
//   words are user/model data, never markup.
// - Links render as links only for http(s); anything else (file://,
//   javascript:) degrades to plain text.
// - Gaps are printed, not hidden: no consent on record, a run that did
//   not complete, lanes whose claims could not be parsed, and the
//   standing limit that host-driven lanes are attested by the host,
//   not independently witnessed.

export function escapeHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Minimal, safe Markdown -> HTML for helper synthesis text. Input is
// escaped FIRST; the only markup produced comes from the patterns
// below. Supports headings, bold, bullet/numbered lists, paragraphs,
// and http(s) links.
export function markdownToHtml(md) {
  const esc = escapeHtml(md || "");
  const inline = (t) =>
    t
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" rel="noopener noreferrer">$1</a>')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  const out = [];
  let list = null; // "ul" | "ol"
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of esc.split("\n")) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (h) { closeList(); const lvl = Math.min(h[1].length + 2, 6); out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); continue; }
    if (bullet) { if (list !== "ul") { closeList(); out.push("<ul>"); list = "ul"; } out.push(`<li>${inline(bullet[1])}</li>`); continue; }
    if (numbered) { if (list !== "ol") { closeList(); out.push("<ol>"); list = "ol"; } out.push(`<li>${inline(numbered[1])}</li>`); continue; }
    if (!line.trim()) { closeList(); continue; }
    closeList();
    out.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  return out.join("\n");
}

function firstParagraph(md) {
  const text = String(md || "").split(/\n\s*\n/).map((p) => p.trim()).find(Boolean) || "";
  return text.replace(/^#{1,4}\s+/, "").replace(/\*\*/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}

function fmtDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso || "") : d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function gapsFor(entry, detail) {
  const gaps = [];
  if (!entry.consent) gaps.push("No recorded consent for this run — the approval words are not in the log.");
  if (entry.status && entry.status !== "completed") gaps.push(`Run status: ${entry.status} (not completed).`);
  const unparsed = detail.unparsedLanes || entry.unparsedLanes || [];
  if (unparsed.length) gaps.push(`Claims could not be parsed from ${unparsed.length} lane(s), so agreement detection may be incomplete.`);
  gaps.push("Lanes driven by hand (web chats, app windows) are attested by the host agent, not independently witnessed. This record lives on the owner's machine and shows what Ricommit recorded.");
  return gaps;
}

// entry: a decision-log entry. detail: optional {disagreements,
// agreements, unparsedLanes} — used when the caller has the full
// collect result; entries written after this change carry the detail
// themselves (disagreementDetail / agreementDetail).
export function renderReport(entry, detail = {}) {
  const disagreements = detail.disagreements || entry.disagreementDetail || null;
  const agreements = detail.agreements || entry.agreementDetail || null;
  const lanes = entry.approvedLanes || [];
  const recs = entry.recommendations || [];
  const finalCall = entry.finalCall || firstParagraph(entry.synthesis);
  const gaps = gapsFor(entry, detail);
  const shortId = String(entry.id || "").slice(0, 8);
  const title = `${entry.recipeName || "Ricommit run"} — review record`;

  // ---------- Markdown ----------
  const md = [];
  md.push(`# ${title}`);
  md.push("");
  md.push(`**The question:** ${entry.brief || ""}`);
  md.push("");
  md.push(`**When:** ${fmtDate(entry.date)} · **Record:** ${entry.id || ""} · **Plan:** ${entry.planId || "—"}`);
  md.push("");
  md.push(entry.consent ? `**Approved:** "${entry.consent}"` : `**Approved:** not recorded (see Gaps).`);
  if (lanes.length) {
    md.push("");
    md.push(`## The team`);
    for (const l of lanes) md.push(`- ${l.duty || l.stepId} — ${l.provider}${l.door ? ` (${l.door})` : ""}`);
  }
  if (recs.length) {
    md.push("");
    md.push(`## What each helper concluded`);
    for (const r of recs) md.push(`- **${r.role}** (${r.provider}): ${r.summary}`);
  }
  if (disagreements && disagreements.length) {
    md.push("");
    md.push(`## Where they split`);
    for (const d of disagreements) {
      md.push(`- **${d.topic}**${d.resolved ? " (later resolved)" : ""}`);
      for (const p of d.positions || []) md.push(`  - ${p.provider} — ${p.stance}: ${p.detail}`);
    }
  } else if (entry.disagreementCount) {
    md.push("");
    md.push(`## Where they split`);
    md.push(`${entry.disagreementCount} disagreement(s) were recorded; per-position detail was not kept for this entry.`);
  }
  if (agreements && agreements.length) {
    md.push("");
    md.push(`## Where they agreed`);
    for (const a of agreements) md.push(`- **${a.topic}** — ${(a.positions || []).map((p) => `${p.provider}: ${p.stance}`).join("; ")}`);
  }
  md.push("");
  md.push(`## The final call`);
  md.push(finalCall || "(no synthesis recorded)");
  if (entry.synthesis && entry.synthesis !== finalCall) { md.push(""); md.push(`## Full synthesis`); md.push(entry.synthesis); }
  if ((entry.attachments || []).length) {
    md.push("");
    md.push(`## Evidence the helpers saw`);
    for (const a of entry.attachments) md.push(`- ${a.name} (${a.kind}${a.size ? `, ${a.size} chars` : ""}${a.sha256 ? `, sha256 ${a.sha256}…` : ""})`);
  }
  md.push("");
  md.push(`## Gaps & limits`);
  for (const g of gaps) md.push(`- ${g}`);
  md.push("");
  md.push(`---`);
  md.push(`Generated by Ricommit · plan ${entry.planId || "—"} · manifest ${entry.manifestHash || "—"}`);
  const markdown = md.join("\n") + "\n";

  // ---------- HTML ----------
  const laneRows = lanes.map((l) => `<tr><td>${escapeHtml(l.duty || l.stepId)}</td><td>${escapeHtml(l.provider)}</td><td>${escapeHtml(l.door || "—")}</td></tr>`).join("\n");
  const recItems = recs.map((r) => `<li><strong>${escapeHtml(r.role)}</strong> <span class="prov">${escapeHtml(r.provider)}</span><br>${escapeHtml(r.summary)}</li>`).join("\n");
  const splitHtml = disagreements && disagreements.length
    ? `<h2>Where they split</h2>` + disagreements.map((d) => `<div class="split"><strong>${escapeHtml(d.topic)}</strong>${d.resolved ? ' <span class="ok">(later resolved)</span>' : ""}<ul>${(d.positions || []).map((p) => `<li><span class="prov">${escapeHtml(p.provider)}</span> — ${escapeHtml(p.stance)}: ${escapeHtml(p.detail)}</li>`).join("")}</ul></div>`).join("\n")
    : entry.disagreementCount
      ? `<h2>Where they split</h2><p>${entry.disagreementCount} disagreement(s) were recorded; per-position detail was not kept for this entry.</p>`
      : `<h2>Where they split</h2><p>No disagreements were recorded.</p>`;
  const agreeHtml = agreements && agreements.length
    ? `<h2>Where they agreed</h2><ul>${agreements.map((a) => `<li><strong>${escapeHtml(a.topic)}</strong> — ${(a.positions || []).map((p) => `${escapeHtml(p.provider)}: ${escapeHtml(p.stance)}`).join("; ")}</li>`).join("")}</ul>`
    : "";
  const attachHtml = (entry.attachments || []).length
    ? `<h2>Evidence the helpers saw</h2><ul>${entry.attachments.map((a) => `<li>${escapeHtml(a.name)} <span class="prov">${escapeHtml(a.kind)}${a.size ? `, ${a.size} chars` : ""}${a.sha256 ? `, sha256 ${escapeHtml(a.sha256)}…` : ""}</span></li>`).join("")}</ul>`
    : "";
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { --paper:#FBF9F3; --card:#FFFDF8; --ink:#1D1A15; --faint:#6D665B; --red:#BC2A1B; --blue:#1F3A7D; --line:#E3DCCB; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font:16px/1.55 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 32px 20px 56px; }
  .brand { font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--red); font-weight: 700; }
  h1 { font-size: 28px; line-height: 1.2; margin: 6px 0 4px; }
  .meta { color: var(--faint); font-size: 13px; margin-bottom: 20px; }
  .question { background: var(--card); border:1px solid var(--line); border-left: 4px solid var(--blue); padding: 14px 16px; font-size: 18px; margin: 0 0 20px; }
  h2 { font-size: 15px; letter-spacing: .06em; text-transform: uppercase; margin: 28px 0 8px; color: var(--ink); }
  table { width: 100%; border-collapse: collapse; background: var(--card); border: 1px solid var(--line); }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); font-size: 14px; vertical-align: top; }
  th { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: var(--faint); }
  ul { margin: 6px 0; padding-left: 20px; }
  li { margin: 6px 0; }
  .prov { color: var(--faint); font-size: 13px; }
  .verdict { background: var(--card); border: 1px solid var(--line); border-left: 4px solid var(--red); padding: 6px 16px; }
  .split { background: var(--card); border: 1px solid var(--line); padding: 10px 14px; margin: 8px 0; }
  .ok { color: #2E6B34; }
  .gaps { color: var(--faint); font-size: 14px; }
  footer { margin-top: 36px; border-top: 1px solid var(--line); padding-top: 10px; color: var(--faint); font-size: 12px; word-break: break-all; }
  @media print { body { background: #fff; } main { padding: 0; } }
</style>
</head>
<body>
<main>
  <div class="brand">Ricommit · Review record</div>
  <h1>${escapeHtml(entry.recipeName || "Ricommit run")}</h1>
  <div class="meta">${escapeHtml(fmtDate(entry.date))} · Record ${escapeHtml(shortId)} · Plan ${escapeHtml(entry.planId || "—")}</div>
  <p class="question">${escapeHtml(entry.brief || "")}</p>
  <h2>Approved</h2>
  ${entry.consent ? `<p>&ldquo;${escapeHtml(entry.consent)}&rdquo;</p>` : `<p>Not recorded — see Gaps &amp; limits.</p>`}
  ${lanes.length ? `<h2>The team</h2><table><tr><th>Duty</th><th>Helper</th><th>Where it ran</th></tr>${laneRows}</table>` : ""}
  ${recs.length ? `<h2>What each helper concluded</h2><ul>${recItems}</ul>` : ""}
  ${splitHtml}
  ${agreeHtml}
  <h2>The final call</h2>
  <div class="verdict">${markdownToHtml(finalCall || "")}</div>
  ${entry.synthesis && entry.finalCall ? `<h2>Full synthesis</h2>${markdownToHtml(entry.synthesis)}` : (!entry.finalCall && entry.synthesis && entry.synthesis !== finalCall ? `<h2>Full synthesis</h2>${markdownToHtml(entry.synthesis)}` : "")}
  ${attachHtml}
  <h2>Gaps &amp; limits</h2>
  <ul class="gaps">${gaps.map((g) => `<li>${escapeHtml(g)}</li>`).join("")}</ul>
  <footer>Generated by Ricommit · decision ${escapeHtml(entry.id || "")} · manifest ${escapeHtml(entry.manifestHash || "—")}</footer>
</main>
</body>
</html>
`;
  return { markdown, html, shortId };
}
