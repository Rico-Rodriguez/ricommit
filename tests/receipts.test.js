import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { receiptFor, receiptToken, checkReceipt, stripReceipt, receiptTailFor } from "../src/receipts.js";
import { buildPlan } from "../src/plan.js";

const run = promisify(execFile);

const rec = (surface, provider) => ({ surface, provider, state: "connected", at: new Date().toISOString() });
function verifiedDoors() {
  return [
    { surface: "the Claude program on this computer", provider: "claude", state: "connected", at: new Date().toISOString() },
    { surface: "the Gemini program on this computer", provider: "gemini", state: "connected", at: new Date().toISOString() },
    { surface: "the Codex program on this computer", provider: "codex", state: "connected", at: new Date().toISOString() },
  ];
}

test("receipt token is bound to the plan and the lane", () => {
  assert.equal(receiptToken("hash-a", "primary"), receiptToken("hash-a", "primary"));
  assert.notEqual(receiptToken("hash-a", "primary"), receiptToken("hash-a", "second"));
  assert.notEqual(receiptToken("hash-a", "primary"), receiptToken("hash-b", "primary"));
});

test("receipt tail comes from the last content-bearing attachment, else the brief", () => {
  const withAtt = { brief: "the brief", attachments: [
    { name: "a.md", sentChars: 5, tailLine: "end of a" },
    { name: "b.md", sentChars: 5, tailLine: "end of b" },
  ] };
  assert.deepEqual(receiptTailFor(withAtt), { tail: "end of b", sourceName: "b.md" });
  const briefOnly = { brief: "first line\nlast line of brief", attachments: [] };
  assert.deepEqual(receiptTailFor(briefOnly), { tail: "last line of brief", sourceName: "the brief" });
});

test("checkReceipt passes a proper echo and refuses a missing or wrong one", () => {
  const r = { token: "abc1234567", tail: "the final line" };
  assert.equal(checkReceipt(`RECEIPT abc1234567 | the final line\n\nThe answer.`, r).ok, true);
  assert.equal(checkReceipt(`The answer with no receipt.`, r).ok, false);
  assert.equal(checkReceipt(`RECEIPT abc1234567 | some other line\n\nThe answer.`, r).ok, false);
  assert.equal(checkReceipt(`RECEIPT 0000000000 | the final line\n\nThe answer.`, r).ok, false);
  // Whitespace differences in the echoed tail do not fail the lane.
  assert.equal(checkReceipt(`RECEIPT abc1234567 |   the   final   line  \n\nThe answer.`, r).ok, true);
});

test("stripReceipt removes the proof line and keeps the answer", () => {
  const text = "RECEIPT abc1234567 | the final line\n\nThe answer.\nMore answer.";
  assert.equal(stripReceipt(text, "abc1234567"), "The answer.\nMore answer.");
});

test("every live plan lane carries a receipt, and the plan says what it is for", () => {
  const p = buildPlan({
    recipeId: "second-opinion", brief: "Should I refinance?\nRates are falling.",
    live: true, verifications: verifiedDoors(),
    attachments: [{ name: "notes.txt", kind: "file", content: "line one\nthe very last line" }],
  });
  for (const lane of p.lanes) {
    assert.ok(lane.receipt && lane.receipt.token, `${lane.stepId} carries a token`);
    assert.equal(lane.receipt.tail, "the very last line");
    assert.equal(lane.receipt.sourceName, "notes.txt");
  }
  assert.ok(p.lines.some((l) => /Delivery receipts:/.test(l)));
});

test("record-lane refuses a lane whose receipt is missing or wrong, and records a good one", async () => {
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ricommit-receipt-"));
  const env = {
    ...process.env,
    RICOMMIT_DECISIONS_FILE: join(dir, "decisions.json"),
    RICOMMIT_APPROVALS_FILE: join(dir, "approvals.json"),
    RICOMMIT_HOST_RUNS_FILE: join(dir, "host-runs.json"),
  };
  const surfaces = JSON.stringify({ "attack-a": "Gemini web chat", "attack-b": "Claude web chat", synthesis: "Codex web chat" });
  const planned = JSON.parse((await run("node", ["bin/ricommit.mjs", "plan", "red-team", "--brief", "receipt test brief", "--demo", "--surfaces", surfaces], { cwd: process.cwd(), env })).stdout);
  const approved = JSON.parse((await run("node", ["bin/ricommit.mjs", "approve", planned.plan.planId, "--consent", "yes"], { cwd: process.cwd(), env })).stdout);
  const laneFile = (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; };
  const noReceipt = laneFile("bad.md", "Risks everywhere.\nCLAIMS:\n- risk | high | it breaks");
  const refused = await run("node", ["bin/ricommit.mjs", "record-lane", "--approval", approved.approvalToken, "--step", "attack-a", "--file", noReceipt], { cwd: process.cwd(), env })
    .then(() => null, (e) => JSON.parse(e.stdout));
  assert.equal(refused.ok, false);
  assert.match(refused.error, /Delivery receipt failed for lane attack-a/);
  // The refusal did not consume the approval: a fresh answer with the
  // receipt still opens the run.
  const lane = planned.plan.lanes.find((l) => l.stepId === "attack-a");
  const good = laneFile("good.md", `RECEIPT ${lane.receipt.token} | ${lane.receipt.tail}\nRisks everywhere.\nCLAIMS:\n- risk | high | it breaks`);
  const first = JSON.parse((await run("node", ["bin/ricommit.mjs", "record-lane", "--approval", approved.approvalToken, "--step", "attack-a", "--file", good], { cwd: process.cwd(), env })).stdout);
  assert.ok(first.runId);
  assert.equal(first.recorded.receiptVerified, true);
});

test("a supplied draft replaces the draft lane: hash-checked, owner-recorded, no helper", async () => {
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "ricommit-supplied-"));
  const env = {
    ...process.env,
    RICOMMIT_DECISIONS_FILE: join(dir, "decisions.json"),
    RICOMMIT_APPROVALS_FILE: join(dir, "approvals.json"),
    RICOMMIT_HOST_RUNS_FILE: join(dir, "host-runs.json"),
  };
  const draftPath = join(dir, "my-answer.md");
  writeFileSync(draftPath, "My existing answer.\nIt ends here.");
  const surfaces = JSON.stringify({ critique: "Gemini web chat", revise: "Claude web chat", synthesis: "Codex web chat" });
  const planned = JSON.parse((await run("node", ["bin/ricommit.mjs", "plan", "draft-critique-revise", "--brief", "check the answer I already have", "--demo", "--surfaces", surfaces, "--existing-draft", draftPath], { cwd: process.cwd(), env })).stdout);
  const draftLane = planned.plan.lanes.find((l) => l.stepId === "draft");
  assert.equal(draftLane.supplied, true);
  assert.equal(draftLane.provider, "owner");
  assert.ok(planned.plan.lines.some((l) => /supplied by you/.test(l)));
  const approved = JSON.parse((await run("node", ["bin/ricommit.mjs", "approve", planned.plan.planId, "--consent", "yes"], { cwd: process.cwd(), env })).stdout);
  // A different file under the draft step is refused: the approval
  // covered one exact draft.
  const otherPath = join(dir, "other.md");
  writeFileSync(otherPath, "A different answer entirely.");
  const refused = await run("node", ["bin/ricommit.mjs", "record-lane", "--approval", approved.approvalToken, "--step", "draft", "--file", otherPath], { cwd: process.cwd(), env })
    .then(() => null, (e) => JSON.parse(e.stdout));
  assert.equal(refused.ok, false);
  assert.match(refused.error, /does not match the draft in the approved plan/);
  const first = JSON.parse((await run("node", ["bin/ricommit.mjs", "record-lane", "--approval", approved.approvalToken, "--step", "draft", "--file", draftPath], { cwd: process.cwd(), env })).stdout);
  assert.equal(first.recorded.provider, "owner");
  assert.equal(first.recorded.supplied, true);
  // The remaining lanes run as usual, receipts included.
  const laneFile = (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; };
  const withReceipt = (stepId, body) => {
    const lane = planned.plan.lanes.find((l) => l.stepId === stepId);
    return `RECEIPT ${lane.receipt.token} | ${lane.receipt.tail}\n${body}`;
  };
  await run("node", ["bin/ricommit.mjs", "record-lane", "--run", first.runId, "--step", "critique", "--file", laneFile("c.md", withReceipt("critique", "Weak spots.\nCLAIMS:\n- draft | weak | thin ending"))], { cwd: process.cwd(), env });
  await run("node", ["bin/ricommit.mjs", "record-lane", "--run", first.runId, "--step", "revise", "--file", laneFile("r.md", withReceipt("revise", "My existing answer, strengthened.\nIt ends better.\nCLAIMS:\n- draft | improved | ending fixed"))], { cwd: process.cwd(), env });
  await run("node", ["bin/ricommit.mjs", "record-lane", "--run", first.runId, "--step", "synthesis", "--file", laneFile("s.md", withReceipt("synthesis", "All critique points addressed.\nCLAIMS:\n- draft | improved | confirmed"))], { cwd: process.cwd(), env });
  const collected = JSON.parse((await run("node", ["bin/ricommit.mjs", "collect", "--run", first.runId], { cwd: process.cwd(), env })).stdout);
  assert.equal(collected.status, "completed");
  assert.ok(collected.decisionId);
});

test("buildPlan marks the supplied lane and never asks for its sign-in", () => {
  const p = buildPlan({
    recipeId: "draft-critique-revise", brief: "check this", live: true,
    verifications: verifiedDoors(),
    suppliedDraft: { name: "answer.md", content: "An answer.\nIts last line." },
  });
  const draft = p.lanes.find((l) => l.stepId === "draft");
  assert.equal(draft.supplied, true);
  assert.equal(draft.receipt, undefined);
  assert.ok(p.estimatedTokens > 0);
  // A supplied draft on a workflow with no draft step is refused.
  assert.throws(() => buildPlan({
    recipeId: "second-opinion", brief: "x", live: true, verifications: verifiedDoors(),
    suppliedDraft: { name: "a.md", content: "text" },
  }), /only be supplied to the draft-critique-revise/);
});
