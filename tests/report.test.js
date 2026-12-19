import { test } from "node:test";
import assert from "node:assert/strict";
import { renderReport, markdownToHtml, escapeHtml } from "../src/report.js";

const entry = {
  id: "1a80c4c9-0fcb-4639-9261-0c469fa153d4",
  date: "2026-12-19T08:59:31.856Z",
  brief: "Ricommit can become a popular product.",
  recipeName: "Red Team My Plan",
  recommendations: [
    { provider: "claude", role: "Red team — assumptions check", summary: "speed vs process: attack holds" },
    { provider: "codex", role: "Synthesis — what to fix first", summary: "viability: narrow only" },
  ],
  synthesis: "**Verdict — narrow only.**\n\n### Detail\n\nSome text.",
  disagreementCount: 1,
  disagreementDetail: [
    { topic: "distribution", resolved: false, positions: [{ provider: "codex", stance: "against", detail: "The prompt spreads, the product does not." }] },
  ],
  agreementDetail: [],
  finalCall: "",
  outcome: "completed",
  status: "completed",
  planId: "65ccd0de3aac",
  manifestHash: "abc123",
  approvedLanes: [
    { stepId: "attack-a", duty: "Red team — risks", provider: "codex", door: "Codex inside T3 Code on your PC" },
  ],
  attachments: [{ name: "background.md", kind: "file", size: 3369, sha256: "97fdce0f245d6a3b" }],
  consent: "Proceed — run the rebuilt plan",
};

test("report renders the record in markdown and html", () => {
  const { markdown, html, shortId } = renderReport(entry);
  assert.equal(shortId, "1a80c4c9");
  assert.match(markdown, /Ricommit can become a popular product\./);
  assert.match(markdown, /Proceed — run the rebuilt plan/);
  assert.match(markdown, /distribution/);
  assert.match(markdown, /The prompt spreads, the product does not\./);
  assert.match(markdown, /background\.md/);
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /Where they split/);
  assert.match(html, /The final call/);
  assert.match(html, /<strong>Verdict — narrow only\.<\/strong>/);
});

test("report escapes user and helper text in html", () => {
  const evil = { ...entry, brief: '<script>alert("x")</script>', consent: '"><img src=x onerror=alert(1)>' };
  const { html } = renderReport(evil);
  assert.ok(!html.includes("<script>alert"));
  assert.ok(!html.includes('"><img'));
  assert.match(html, /&lt;script&gt;/);
});

test("markdownToHtml only links http(s) targets", () => {
  const html = markdownToHtml("See [doc](https://example.com/x) and [local](file:///C:/secret) and [bad](javascript:alert(1))");
  assert.match(html, /<a href="https:\/\/example\.com\/x"/);
  assert.ok(!html.includes("file:///"));
  assert.ok(!html.includes("javascript:"));
});

test("missing consent and incomplete status surface as gaps", () => {
  const bare = { ...entry, consent: null, status: "failed", disagreementDetail: null, disagreementCount: 0 };
  const { markdown, html } = renderReport(bare);
  assert.match(markdown, /not recorded/);
  assert.match(markdown, /Run status: failed/);
  assert.match(html, /Gaps &amp; limits/);
});

test("escapeHtml covers the five characters", () => {
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
});
