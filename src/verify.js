// Verification records — the evidence behind Step 0b.
//
// Ricommit's order is verify, THEN staff, THEN plan. Until Dec 18,
// 2026 that order lived only in prose, and the operating agent broke
// it three times in one evening: staffing a plan from memory, then
// "verifying" after the user had already been asked to approve it.
// So the order is now mechanical at the plan layer: a host records
// each surface check here (what was checked, the state found, when),
// and buildPlan refuses any lane whose surface has no fresh
// "connected" record. You cannot staff what you have not verified.
//
// The tool cannot reach into another app and check a sign-in itself;
// the host performs the check on the surface and attests the result.
// What the record guarantees is ORDER and EVIDENCE: a plan that
// exists proves a verification was recorded before it, and the
// decision log's timestamps make violations visible instead of
// deniable.
//
// Self-audit fixes (Dec 18, 2026, round 4): freshness is judged on the
// LATEST record for a (surface, provider) pair — a newer failure
// revokes an older "connected"; future-dated records never count as
// fresh (age must be >= 0); the provider must match the lane being
// staffed; provider values are validated; writes are atomic; a
// corrupt store fails closed instead of silently reading as empty.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const VERIFY_FRESH_MS = 30 * 60 * 1000; // 30 minutes
export const VERIFY_STATES = ["connected", "not-signed-in", "unreachable", "blocked"];
export const VERIFY_PROVIDERS = ["claude", "gemini", "codex"];

export function loadVerifications(file) {
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return []; // no file yet = no records, a normal state
  }
  // A file that exists but does not parse is corruption, not emptiness:
  // fail closed so a wiped store cannot silently unblock planning.
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error(`Verification store at ${file} is corrupt (not a list). Refusing to treat it as empty.`);
  return parsed;
}

export function recordVerification(file, { surface, provider, state, note }) {
  const label = typeof surface === "string" ? surface.trim() : "";
  if (!label) throw new Error("recordVerification needs a non-empty surface label.");
  if (!VERIFY_STATES.includes(state)) {
    throw new Error(`recordVerification needs a state of: ${VERIFY_STATES.join(", ")}`);
  }
  if (provider != null && !VERIFY_PROVIDERS.includes(provider)) {
    throw new Error(`recordVerification provider must be one of: ${VERIFY_PROVIDERS.join(", ")} (or omitted).`);
  }
  const all = loadVerifications(file);
  const rec = { surface: label, provider: provider || null, state, note: note || "", at: new Date().toISOString() };
  all.push(rec);
  mkdirSync(dirname(file), { recursive: true });
  // Atomic replace: a crash mid-write must not corrupt the store.
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmp, JSON.stringify(all, null, 2));
  renameSync(tmp, file);
  return rec;
}

// The latest record for an exact surface label (and provider, when the
// caller names one). Freshness is judged on THIS record only: a newer
// "not-signed-in" revokes an older "connected" immediately.
export function latestVerification(verifications, surface, provider = null) {
  let best = null;
  for (const v of verifications || []) {
    if (v.surface !== surface) continue;
    if (provider && v.provider && v.provider !== provider) continue;
    if (provider && !v.provider) continue; // a record with no provider cannot vouch for a named provider
    const t = Date.parse(v.at);
    if (Number.isNaN(t)) continue;
    if (!best || t >= Date.parse(best.at)) best = v;
  }
  return best;
}

// A lane may be staffed only on a fresh "connected" record for the
// exact surface label the plan declares, from the lane's own provider.
// Age must satisfy 0 <= age <= VERIFY_FRESH_MS: a future-dated record
// is not fresh, it is wrong.
export function freshConnected(verifications, surface, provider = null, now = Date.now()) {
  const latest = latestVerification(verifications, surface, provider);
  if (!latest || latest.state !== "connected") return false;
  const age = now - Date.parse(latest.at);
  return age >= 0 && age <= VERIFY_FRESH_MS;
}
