// Verification records — the evidence behind Step 0b.
//
// Ricommit's order is verify, THEN staff, THEN plan. Until Dec 18,
// 2026 that order lived only in prose, and the operating agent broke
// it three times in one evening: staffing a plan from memory, then
// "verifying" after the user had already been asked to approve it.
// So the order is now mechanical at the plan layer: a host records
// each surface check here (what was checked, the state found, when),
// and buildPlan refuses any lane whose declared surface has no fresh
// "connected" record. You cannot staff what you have not verified.
//
// The tool cannot reach into another app and check a sign-in itself;
// the host performs the check on the surface and attests the result.
// What the record guarantees is ORDER and EVIDENCE: a plan that
// exists proves a verification was recorded before it, and the
// decision log's timestamps make violations visible instead of
// deniable.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const VERIFY_FRESH_MS = 30 * 60 * 1000; // 30 minutes
export const VERIFY_STATES = ["connected", "not-signed-in", "unreachable", "blocked"];

export function loadVerifications(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordVerification(file, { surface, provider, state, note }) {
  if (!surface || !VERIFY_STATES.includes(state)) {
    throw new Error(`recordVerification needs a surface and a state of: ${VERIFY_STATES.join(", ")}`);
  }
  const all = loadVerifications(file);
  const rec = { surface, provider: provider || null, state, note: note || "", at: new Date().toISOString() };
  all.push(rec);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(all, null, 2));
  return rec;
}

// A lane may be staffed only on a fresh "connected" record for the
// exact surface label the plan declares.
export function freshConnected(verifications, surface, now = Date.now()) {
  return (verifications || []).some(
    (v) => v.surface === surface && v.state === "connected" && now - Date.parse(v.at) <= VERIFY_FRESH_MS,
  );
}
