// The standing staffing sheet — the user's team, decided ONCE.
//
// Step 0c used to ask the user to staff every run. The feasibility red
// teams (Dec 18, 2026) named that ritual as the product's main friction,
// and the owner ruled: decide the team once. The sheet stores the user's
// per-step choices (provider/effort assignments + surfaces) in exactly
// the shapes `plan`/`run` already accept. Plans built without explicit
// --assignments/--surfaces flags fall back to the sheet; explicit flags
// always win, per step and per field. The user changes the sheet by
// asking ("change staffing") — the agent never edits it silently.
//
// The sheet is keyed by step id. `synthesis` is shared by every recipe,
// so that choice carries across workflows; other steps are decided the
// first time their workflow runs. Corrupt sheet -> throw (fail closed,
// like every other store in this codebase).

import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function checkShape(sheet) {
  if (!isPlainObject(sheet)) throw new Error("Staffing sheet is corrupt: expected a JSON object.");
  for (const key of ["assignments", "surfaces"]) {
    if (sheet[key] !== undefined && !isPlainObject(sheet[key])) {
      throw new Error(`Staffing sheet is corrupt: "${key}" must be an object keyed by step id.`);
    }
    for (const [stepId, value] of Object.entries(sheet[key] || {})) {
      if (!isPlainObject(value)) throw new Error(`Staffing sheet is corrupt: ${key}.${stepId} must be an object.`);
    }
  }
  return {
    assignments: sheet.assignments || {},
    surfaces: sheet.surfaces || {},
    updatedAt: sheet.updatedAt || null,
    note: sheet.note || null,
  };
}

export function loadStaffing(file) {
  if (!existsSync(file)) return null;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new Error(`Staffing sheet at ${file} is not valid JSON — refusing to guess the user's team. Fix or delete the file.`);
  }
  return checkShape(parsed);
}

export function saveStaffing(file, sheet) {
  const clean = checkShape(sheet);
  const out = { ...clean, updatedAt: new Date().toISOString() };
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(out, null, 2));
  renameSync(tmp, file);
  return out;
}

// Merge a sheet into run options. Explicit flags win: per step, and per
// field within a step. Returns fresh objects; inputs are not mutated.
// When stepIds is given (the recipe being planned), only sheet entries
// for those steps merge — the sheet holds steps from every recipe the
// user has staffed, and a plan must never inherit another recipe's steps.
export function applyStaffing({ assignments, surfaces }, sheet, stepIds = null) {
  if (!sheet) return { assignments, surfaces };
  const inScope = (stepId) => !stepIds || stepIds.includes(stepId);
  // String shorthand is valid input ({"primary":"codex"} — see
  // canonical.js), but spreading a string into an object spreads its
  // CHARACTERS (Astra audit fix, Dec 21, 2026): with a sheet present,
  // a string override was mangled and the saved provider silently
  // survived. Normalize shorthand to objects before merging.
  const asAssignment = (v) => (typeof v === "string" ? { provider: v } : v);
  const asSurface = (v) => (typeof v === "string" ? { label: v } : v);
  const merge = (explicit, fromSheet, normalize) => {
    if (!fromSheet || !Object.keys(fromSheet).length) return explicit;
    const out = {};
    for (const [stepId, value] of Object.entries(fromSheet)) if (inScope(stepId)) out[stepId] = { ...normalize(value) };
    for (const [stepId, value] of Object.entries(explicit || {})) {
      out[stepId] = { ...(out[stepId] || {}), ...normalize(value) };
    }
    return Object.keys(out).length ? out : explicit;
  };
  return {
    assignments: merge(assignments, sheet.assignments, asAssignment),
    surfaces: merge(surfaces, sheet.surfaces, asSurface),
  };
}
