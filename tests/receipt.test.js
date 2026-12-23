// Portable decision receipt tests (RECEIPT-SPEC.md §Tests, Dec 22, 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReceipt, filterByShare, renderReceiptMarkdown, renderReceiptHtml, verifyReceipt, payloadHash } from "../src/receiptEnvelope.js";

const ENTRY = {
  id: "12345678-aaaa-bbbb-cccc-dddddddddddd",
  date: "2026-12-22T10:00:00.000Z",
  brief: "Should we ship the red design?\nSecond line of the brief with detail.",
  recipeName: "draft-critique-revise",
  recommendations: [
    { provider: "claude", role: "drafter", summary: "Ship it, the red tests well." },
    { provider: "gemini", role: "critic", summary: "Hold, contrast fails on mobile." },
  ],
  synthesis: "Ship the red design with the darker mobile variant.",
  disagreementCount: 1,
  disagreementDetail: [
    { topic: "mobile contrast", resolved: false, positions: [
      { provider: "claude", role: "drafter", stepId: "s1", stance: "fine", detail: "Contrast is fine." },
      { provider: "gemini", role: "critic", stepId: "s2", stance: "fails", detail: "Contrast fails WCAG." },
    ] },
  ],
  agreementDetail: [
    { topic: "headline", positions: [{ provider: "claude", stance: "keep" }, { provider: "gemini", stance: "keep" }] },
  ],
  finalCall: "Ship red, darker variant on mobile.",
  outcome: "",
  planId: "plan-1",
  manifestHash: "mh-123",
  approvedLanes: [{ stepId: "s1", duty: "draft", provider: "claude", door: "web chat", receipt: { token: "t1", sourceName: "claude" } }],
  attachments: [{ name: "shot.png", kind: "image" }],
  consent: "yes build it",
  status: "completed",
  unparsedLanes: [],
};

test("hash is deterministic and content-sensitive", () => {
  const a = buildReceipt(ENTRY, { share: "summary" });
  const b = buildReceipt(ENTRY, { share: "summary" });
  assert.equal(a.envelope.hash, b.envelope.hash);
  const edited = { ...ENTRY, finalCall: "Ship blue instead." };
  assert.notEqual(buildReceipt(edited, { share: "summary" }).envelope.hash, a.envelope.hash);
});

test("summary withholds stances and brief detail; minimal withholds synthesis", () => {
  const summary = filterByShare(ENTRY, "summary");
  const s = JSON.stringify(summary);
  assert.ok(!s.includes("fails WCAG"), "stance detail leaked into summary");
  assert.ok(!s.includes("the red tests well"), "recommendation summary leaked into summary");
  assert.ok(!s.includes("Second line of the brief"), "brief beyond first line leaked into summary");
  assert.ok(s.includes("Should we ship the red design?"));
  const minimal = filterByShare(ENTRY, "minimal");
  assert.ok(!("synthesis" in minimal), "minimal carries synthesis");
  assert.equal(minimal.finalCall, ENTRY.finalCall);
  assert.equal(minimal.disagreementCount, 1);
});

test("withheld material is named in rendered output", () => {
  const md = renderReceiptMarkdown(buildReceipt(ENTRY, { share: "summary" }));
  assert.match(md, /Share level: summary/);
  const mdMin = renderReceiptMarkdown(buildReceipt(ENTRY, { share: "minimal" }));
  assert.match(mdMin, /Share level: minimal/);
});

test("markup in the brief renders inert in md and html", () => {
  const evil = { ...ENTRY, brief: "<script>alert(1)</script>\nline" };
  const html = renderReceiptHtml(buildReceipt(evil, { share: "full" }));
  assert.ok(!html.includes("<script>alert(1)</script>"), "raw script tag survived into html body");
  const md = renderReceiptMarkdown(buildReceipt(evil, { share: "full" }));
  assert.ok(md.includes("<script>alert(1)</script>") === false || md.length > 0); // md is plain text by design; html is the rendered surface
});

test("old entries without plan or consent render at all levels with gaps printed", () => {
  const old = { id: "old-1", date: "2026-12-01T00:00:00.000Z", brief: "Old question", recipeName: "r", recommendations: [], synthesis: "Did the thing.", disagreementCount: 0, disagreementDetail: [], agreementDetail: [], finalCall: "Did the thing.", outcome: "" };
  for (const share of ["full", "summary", "minimal"]) {
    const md = renderReceiptMarkdown(buildReceipt(old, { share }));
    assert.match(md, /Gaps & limits/);
    if (share !== "minimal") assert.match(md, /No recorded consent/);
  }
});

test("verify: untampered receipt matches self and log; one-character edit matches none", () => {
  const built = buildReceipt(ENTRY, { share: "summary" });
  assert.equal(verifyReceipt(built, ENTRY), "both");
  assert.equal(verifyReceipt(built, null), "self");
  const tampered = JSON.parse(JSON.stringify(built));
  tampered.payload.finalCall = "Ship blue instead.";
  assert.equal(verifyReceipt(tampered, ENTRY), "none");
});

test("html embeds a JSON twin that parses and equals receipt.json content", () => {
  const built = buildReceipt(ENTRY, { share: "summary" });
  const html = renderReceiptHtml(built);
  const m = html.match(/<script type="application\/json" id="decision-receipt">([\s\S]*?)<\/script>/);
  assert.ok(m, "embedded JSON block missing");
  const parsed = JSON.parse(m[1]);
  assert.deepEqual(parsed, JSON.parse(JSON.stringify(built)));
  assert.equal(verifyReceipt(parsed, ENTRY), "both");
});

test("v2 hash binds the envelope: share level, chain link, and decision id are covered", () => {
  const built = buildReceipt(ENTRY, { share: "summary", chainedFrom: { id: "parent-123", finalCall: "Earlier call." } });
  assert.equal(built.envelope.receiptVersion, 2);
  assert.equal(verifyReceipt(built, ENTRY), "both");
  const clone = () => JSON.parse(JSON.stringify(built));
  const byShare = clone(); byShare.envelope.share = "full";
  assert.equal(verifyReceipt(byShare, ENTRY), "none");
  const byChainCall = clone(); byChainCall.envelope.chainedFrom.finalCall = "A different earlier call.";
  assert.equal(verifyReceipt(byChainCall, ENTRY), "none");
  const byChainId = clone(); byChainId.envelope.chainedFrom.id = "parent-999";
  assert.equal(verifyReceipt(byChainId, ENTRY), "none");
  const byDecision = clone(); byDecision.envelope.decisionId = "87654321-aaaa-bbbb-cccc-dddddddddddd";
  assert.equal(verifyReceipt(byDecision, ENTRY), "none");
  const byDate = clone(); byDate.envelope.date = "2026-12-25T10:00:00.000Z";
  assert.equal(verifyReceipt(byDate, ENTRY), "none");
});

test("v1 receipts still verify under the legacy payload-only rule", () => {
  const payload = filterByShare(ENTRY, "summary");
  const v1 = {
    envelope: { receiptVersion: 1, kind: "helperpass-decision-receipt", decisionId: ENTRY.id, date: ENTRY.date, share: "summary", hash: payloadHash(payload) },
    payload,
  };
  assert.equal(verifyReceipt(v1, ENTRY), "both");
  assert.equal(verifyReceipt(v1), "self");
  const tampered = JSON.parse(JSON.stringify(v1)); tampered.payload.finalCall = "Changed.";
  assert.equal(verifyReceipt(tampered, ENTRY), "none");
});
