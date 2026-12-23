// What-crossed view tests (Dec 22, 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCrossed, renderCrossedMarkdown, renderCrossedHtml } from "../src/crossed.js";

const ENTRY = {
  id: "crossed-1",
  date: "2026-12-22T10:00:00.000Z",
  brief: "Review this plan.",
  recipeName: "draft-critique-revise",
  recommendations: [],
  synthesis: "ok",
  disagreementCount: 0,
  disagreementDetail: [],
  agreementDetail: [],
  finalCall: "ok",
  outcome: "",
  planId: "plan-1",
  manifestHash: "mh",
  approvedLanes: [
    { stepId: "s1", duty: "draft", provider: "claude", door: "web chat" },
    { stepId: "s2", duty: "critique", provider: "gemini", door: "web chat" },
  ],
  attachments: [
    { name: "big.txt", kind: "text", size: 50000, sentChars: 12000, sha256: "abcdef0123456789", truncated: true },
    { name: "small.txt", kind: "text", size: 800, sentChars: 800, sha256: "1234567890abcdef", truncated: false },
  ],
  consent: "go",
  status: "completed",
};

test("truncated attachment shows sent vs held-back; untruncated shows full", () => {
  const m = buildCrossed(ENTRY);
  const big = m.attachments[0];
  assert.equal(big.sentChars, 12000);
  assert.equal(big.heldBackChars, 38000);
  assert.equal(big.truncated, true);
  const small = m.attachments[1];
  assert.equal(small.heldBackChars, 0);
  assert.equal(small.truncated, false);
  const md = renderCrossedMarkdown(m);
  assert.match(md, /12000 of 50000 characters sent/);
  assert.match(md, /38000 of 50000 characters were held back/);
});

test("brief section states the recorded length and the packet cap", () => {
  const md = renderCrossedMarkdown(buildCrossed(ENTRY));
  assert.match(md, /The brief/);
  assert.match(md, /20000/);
});

test("did-not-send names the standing withholdings in run-scoped wording", () => {
  const md = renderCrossedMarkdown(buildCrossed(ENTRY));
  assert.match(md, /## What this run did not send/);
  assert.match(md, /approval words and the decision log itself are not placed in any helper's packet/);
  assert.match(md, /written at that helper's provider, outside this machine/);
  assert.doesNotMatch(md, /never crossed|never left the machine/);
});

test("entry without attachments or lanes still renders", () => {
  const bare = { id: "bare-1", date: "2026-12-01T00:00:00.000Z", brief: "q", recipeName: "r", recommendations: [], synthesis: "", disagreementCount: 0, disagreementDetail: [], agreementDetail: [], finalCall: "", outcome: "" };
  const md = renderCrossedMarkdown(buildCrossed(bare));
  assert.match(md, /Attachments\*\*, none/);
  assert.match(md, /No lane detail was kept/);
});

test("attachment names render inert in html", () => {
  const evil = { ...ENTRY, attachments: [{ name: "<script>alert(1)</script>", kind: "text", size: 10, sentChars: 10, sha256: "x", truncated: false }] };
  const html = renderCrossedHtml(buildCrossed(evil));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.match(html, /&lt;script&gt;/);
});
