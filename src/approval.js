// Plans and approvals — the consent layer (self-audit fix, round 4).
//
// Before round 4 the "approval gate" was a deterministic hash the run
// command itself printed when it refused: any agent could read the
// plan id off the refusal and approve its own run, and one approval
// replayed forever. The audit's ruling was that an approval must be
// an artifact the run cannot mint for itself.
//
// How it works now:
// - `plan` stores the canonical run (src/canonical.js) under its plan
//   id. The plan id identifies a plan; it authorizes nothing.
// - `approve` is a separate, deliberate command. The host runs it only
//   after the user says yes, and must record WHAT the user said (the
//   consent text). It issues a single-use token bound to the plan's
//   manifest hash, expiring after 30 minutes.
// - `run` must present the token. The token is consumed (marked used)
//   before anything executes, and the run's own canonical inputs must
//   hash to the approved manifest — different brief, helpers,
//   attachments, surfaces, or rounds will not match.
//
// Honest limit, stated plainly: the host agent is the one who calls
// `approve`, so a host determined to fabricate consent can type words
// the user never said. What this layer guarantees is ORDER and
// EVIDENCE — approval is now a distinct, timestamped, logged act with
// the claimed consent attached, single-use and expiring, instead of a
// hash any caller could compute silently. A fabricated approval leaves
// a record the user can see and dispute; before, it left nothing.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

export const APPROVAL_TTL_MS = 30 * 60 * 1000; // matches the verification freshness window

function loadStore(file) {
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return { plans: {}, approvals: {} };
  }
  const parsed = JSON.parse(raw); // corrupt store fails closed, never silently empty
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Approval store at ${file} is corrupt. Refusing to continue.`);
  }
  return { plans: parsed.plans || {}, approvals: parsed.approvals || {} };
}

function saveStore(file, store) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmp, JSON.stringify(store, null, 2));
  renameSync(tmp, file);
}

export function savePlan(file, { planId, canonical, manifestHash }) {
  const store = loadStore(file);
  store.plans[planId] = { canonical, manifestHash, createdAt: new Date().toISOString() };
  saveStore(file, store);
  return store.plans[planId];
}

export function getPlan(file, planId) {
  return loadStore(file).plans[planId] || null;
}

export function issueApproval(file, { planId, consent, acceptMidRunInput = false }) {
  const said = typeof consent === "string" ? consent.trim() : "";
  if (!said) {
    throw new Error("Approval needs the user's own words: pass --consent \"<what the user said>\". An approval with no recorded yes is not an approval.");
  }
  const store = loadStore(file);
  const plan = store.plans[planId];
  if (!plan) throw new Error(`No stored plan with id ${planId}. Build the plan first (the plan command), show it to the user, then approve it.`);
  const now = Date.now();
  const token = randomUUID();
  const record = {
    planId,
    manifestHash: plan.manifestHash,
    consent: said,
    acceptMidRunInput: Boolean(acceptMidRunInput),
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + APPROVAL_TTL_MS).toISOString(),
    usedAt: null,
  };
  store.approvals[token] = record;
  saveStore(file, store);
  return { token, record };
}

// Consume = check AND burn. The token is marked used before the run
// starts, so a failed or interrupted run cannot be silently retried
// under the same approval — a retry is a new plan, a new yes.
export function consumeApproval(file, { token, manifestHash, now = Date.now() }) {
  if (!token) return { ok: false, reason: "No approval token was presented. Build the plan, show it to the user, and run the approve command after they say yes." };
  const store = loadStore(file);
  const record = store.approvals[token];
  if (!record) return { ok: false, reason: "That approval token is not recognized. Approvals are issued by the approve command after the user says yes." };
  if (record.usedAt) return { ok: false, reason: `That approval was already used at ${record.usedAt}. Approvals are single-use: build the plan again and get a fresh yes.` };
  if (now > Date.parse(record.expiresAt)) return { ok: false, reason: `That approval expired at ${record.expiresAt}. Approvals last 30 minutes: build the plan again and get a fresh yes.` };
  if (record.manifestHash !== manifestHash) {
    return { ok: false, reason: "This run does not match the approved plan (brief, helpers, attachments, surfaces, or rounds differ). Show the user the plan for THIS run and get a yes for it." };
  }
  record.usedAt = new Date(now).toISOString();
  store.approvals[token] = record;
  saveStore(file, store);
  return { ok: true, record };
}

export function getApproval(file, token) {
  if (!token) return null;
  return loadStore(file).approvals[token] || null;
}
