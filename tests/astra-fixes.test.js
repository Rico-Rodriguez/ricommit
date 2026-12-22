// Regression tests for the Astra 6.3 High audit fixes (Dec 21, 2026).
// Each test names the finding it pins. The audit's raw answer lives in
// ~/workspace/helperpass-outreach/audit-2026-12-21/ASTRA-AUDIT.md.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFileSync, readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const run = promisify(execFile);

test("astra #31: agreements carry positions, and the report renders them", async () => {
  const { findDisagreements } = await import("../src/disagreement.js");
  const { renderReport } = await import("../src/report.js");
  const lanes = [
    { stepId: "a", round: 1, provider: "claude", role: "A", claims: [{ topic: "Timeline", stance: "phased", detail: "checkpoints" }] },
    { stepId: "b", round: 1, provider: "gemini", role: "B", claims: [{ topic: "Timeline", stance: "phased", detail: "staged" }] },
  ];
  const { agreements } = findDisagreements(lanes);
  assert.equal(agreements.length, 1);
  assert.ok(Array.isArray(agreements[0].positions), "agreement has positions");
  assert.equal(agreements[0].positions.length, 2);
  const { markdown } = renderReport({
    id: "test1234", recipeName: "Second Opinion", brief: "q", date: new Date().toISOString(),
    synthesis: "Do it.", disagreementDetail: [], agreementDetail: agreements, approvedLanes: [], recommendations: [],
  });
  assert.match(markdown, /\*\*Timeline\*\* — claude: phased; gemini: phased/);
});

test("astra #4: plan lines show the brief, and flag a truncated brief", async () => {
  const { buildPlan } = await import("../src/plan.js");
  const p = buildPlan({ recipeId: "second-opinion", brief: "Should I repaint the fence?", live: false, requireVerification: false });
  assert.ok(p.lines.some((l) => l.includes("Your question: Should I repaint the fence?")), "plan lines quote the brief");
  const long = buildPlan({ recipeId: "second-opinion", brief: "x".repeat(20001), live: false, requireVerification: false });
  assert.ok(long.lines.some((l) => /Warning: your brief was longer/.test(l)), "truncation is warned about at approval time");
});

test("astra #13: capture files are scoped per plan — different jobs, different files", async () => {
  const { buildPlan } = await import("../src/plan.js");
  const one = buildPlan({ recipeId: "second-opinion", brief: "job one", live: false, requireVerification: false });
  const two = buildPlan({ recipeId: "second-opinion", brief: "job two", live: false, requireVerification: false });
  const again = buildPlan({ recipeId: "second-opinion", brief: "job one", live: false, requireVerification: false });
  assert.notEqual(one.lanes[0].capture, two.lanes[0].capture);
  assert.equal(one.lanes[0].capture, again.lanes[0].capture);
});

test("astra #29/#34: the decision log never stores evidence tail text, and keeps unparsed lanes", async () => {
  const { DecisionLog } = await import("../src/decisionLog.js");
  const f = join(mkdtempSync(join(tmpdir(), "ricommit-log-")), "decisions.json");
  const log = new DecisionLog(f);
  const entry = await log.add({
    brief: "b", recipeName: "R", recommendations: [], synthesis: "s", disagreements: [],
    plan: { planId: "p1", manifestHash: "h1", lanes: [{ stepId: "primary", duty: "Primary", provider: "claude", door: "d", receipt: { token: "tok123", tail: "SECRET TAIL LINE", sourceName: "brief" } }] },
    attachments: [{ name: "doc.txt", kind: "file", sha256: "abc", tailLine: "SECRET TAIL LINE" }],
    unparsedLanes: [{ stepId: "second", round: 1, provider: "gemini" }],
  });
  const raw = readFileSync(f, "utf8");
  assert.ok(!raw.includes("SECRET TAIL LINE"), "no evidence text in the log");
  assert.equal(entry.approvedLanes[0].receipt.token, "tok123");
  assert.equal(entry.unparsedLanes.length, 1);
});

test("astra #23/#24: a stale DecisionLog instance cannot erase another writer's entries", async () => {
  const { DecisionLog } = await import("../src/decisionLog.js");
  const f = join(mkdtempSync(join(tmpdir(), "ricommit-log-")), "decisions.json");
  const a = new DecisionLog(f);
  await a.list(); // populate A's cache while the log is empty
  const b = new DecisionLog(f);
  await b.add({ brief: "from B", recipeName: "R", recommendations: [], synthesis: "s", disagreements: [] });
  await a.add({ brief: "from A", recipeName: "R", recommendations: [], synthesis: "s", disagreements: [] });
  const entries = await new DecisionLog(f).list();
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => e.brief).sort(), ["from A", "from B"]);
});

test("astra #47: claims parse under Windows CRLF line endings", async () => {
  const { parseClaims } = await import("../src/claims.js");
  const { text, claims } = parseClaims("The answer.\r\nCLAIMS:\r\n- timeline | phased | checkpoints\r\n");
  assert.equal(text, "The answer.");
  assert.equal(claims.length, 1);
  assert.equal(claims[0].topic, "timeline");
});

test("astra #45: a string staffing override beats the sheet instead of being mangled by it", async () => {
  const { applyStaffing } = await import("../src/staffing.js");
  const sheet = { assignments: { primary: { provider: "gemini", effort: "deep" } }, surfaces: {} };
  const merged = applyStaffing({ assignments: { primary: "codex" }, surfaces: null }, sheet, ["primary", "second", "synthesis"]);
  assert.equal(merged.assignments.primary.provider, "codex");
  assert.equal(merged.assignments.primary.effort, "deep"); // sheet field the override did not name is retained
});

test("astra #35: simulated synthesis matches the personas' actual claims", async () => {
  const { simulatedLaneRun } = await import("../src/simulated.js");
  const out = simulatedLaneRun({ provider: "claude", role: "Synthesis", brief: "a test brief", step: { synthesis: true } });
  assert.match(out.text, /split on approach/);
  assert.match(out.text, /Claude and Codex agree on timeline/);
  assert.ok(!/The helpers agree on/.test(out.text), "no blanket agreement claim");
});

// --- CLI-level host-run fixes (#15, #17, #26) -------------------------

async function hostPlan(dir, args) {
  const env = {
    ...process.env,
    RICOMMIT_DECISIONS_FILE: join(dir, "decisions.json"),
    RICOMMIT_APPROVALS_FILE: join(dir, "approvals.json"),
    RICOMMIT_HOST_RUNS_FILE: join(dir, "host-runs.json"),
  };
  const planned = JSON.parse((await run("node", ["bin/ricommit.mjs", "plan", ...args], { cwd: process.cwd(), env })).stdout);
  const approved = JSON.parse((await run("node", ["bin/ricommit.mjs", "approve", planned.plan.planId, "--consent", "yes"], { cwd: process.cwd(), env })).stdout);
  return { env, planned, approved };
}

test("astra #17: record-lane refuses a round beyond the approved plan", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ricommit-host-"));
  const surfaces = JSON.stringify({ "attack-a": "Gemini web chat", "attack-b": "Claude web chat", synthesis: "Codex web chat" });
  const { env, planned, approved } = await hostPlan(dir, ["red-team", "--brief", "round cap test", "--demo", "--surfaces", surfaces]);
  const lane = planned.plan.lanes.find((l) => l.stepId === "attack-a");
  const f = join(dir, "a.md");
  writeFileSync(f, `RECEIPT ${lane.receipt.token} | ${lane.receipt.tail}\nRisks.\nCLAIMS:\n- risk | high | x`);
  const err = await run("node", ["bin/ricommit.mjs", "record-lane", "--approval", approved.approvalToken, "--step", "attack-a", "--round", "2", "--file", f], { cwd: process.cwd(), env }).then(() => null, (e) => e);
  assert.ok(err, "round 2 on a 1-round plan must fail");
  assert.match(JSON.parse(err.stdout).error, /beyond this plan's approved/);
});

test("astra #26: collect is idempotent — same decision, logged once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ricommit-host-"));
  const surfaces = JSON.stringify({ "attack-a": "Gemini web chat", "attack-b": "Claude web chat", synthesis: "Codex web chat" });
  const { env, planned, approved } = await hostPlan(dir, ["red-team", "--brief", "idempotent test", "--demo", "--surfaces", surfaces]);
  const laneFile = (name, stepId, text, claim) => {
    const lane = planned.plan.lanes.find((l) => l.stepId === stepId);
    const p = join(dir, name);
    writeFileSync(p, `RECEIPT ${lane.receipt.token} | ${lane.receipt.tail}\n${text}\nCLAIMS:\n- ${claim}`);
    return p;
  };
  const first = JSON.parse((await run("node", ["bin/ricommit.mjs", "record-lane", "--approval", approved.approvalToken, "--step", "attack-a", "--file", laneFile("a.md", "attack-a", "Risks.", "risk | high | x")], { cwd: process.cwd(), env })).stdout);
  await run("node", ["bin/ricommit.mjs", "record-lane", "--run", first.runId, "--step", "attack-b", "--file", laneFile("b.md", "attack-b", "Assumptions.", "risk | low | y")], { cwd: process.cwd(), env });
  await run("node", ["bin/ricommit.mjs", "record-lane", "--run", first.runId, "--step", "synthesis", "--file", laneFile("s.md", "synthesis", "Fix first.", "risk | high | z")], { cwd: process.cwd(), env });
  const c1 = JSON.parse((await run("node", ["bin/ricommit.mjs", "collect", "--run", first.runId], { cwd: process.cwd(), env })).stdout);
  const c2 = JSON.parse((await run("node", ["bin/ricommit.mjs", "collect", "--run", first.runId], { cwd: process.cwd(), env })).stdout);
  assert.equal(c2.decisionId, c1.decisionId);
  assert.equal(c2.alreadyCollected, true);
  const entries = JSON.parse(readFileSync(join(dir, "decisions.json"), "utf8"));
  assert.equal(entries.length, 1);
});

test("astra #15: a supplied draft is recorded verbatim, claims block and all", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ricommit-host-"));
  const draftText = "My existing draft.\nIt ends with a claims-looking block.\nCLAIMS:\n- stance | mine | do not strip";
  const draftPath = join(dir, "draft.md");
  writeFileSync(draftPath, draftText);
  const surfaces = JSON.stringify({ critique: "Gemini web chat", revise: "Claude web chat", synthesis: "Codex web chat" });
  const { env, planned, approved } = await hostPlan(dir, ["draft-critique-revise", "--brief", "check my draft", "--demo", "--surfaces", surfaces, "--existing-draft", draftPath]);
  const first = JSON.parse((await run("node", ["bin/ricommit.mjs", "record-lane", "--approval", approved.approvalToken, "--step", "draft", "--file", draftPath], { cwd: process.cwd(), env })).stdout);
  assert.ok(first.runId);
  const store = JSON.parse(readFileSync(join(dir, "host-runs.json"), "utf8"));
  const lane = store[first.runId].lanes.find((l) => l.stepId === "draft");
  assert.equal(lane.text, draftText);
  assert.deepEqual(lane.claims, []);
});
