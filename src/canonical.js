// Canonical run inputs — the ONE normalization every layer shares.
//
// Self-audit fix (Dec 18, 2026, round 4): before this module, plan,
// estimate, and execution each interpreted the run's inputs their own
// way, and the differences were the holes: attachments never reached
// the plan at all; a string assignment ({"primary":"codex"}) was
// unwrapped by the engine but ignored by the plan, so a lane executed
// a different provider than the one approved; an invalid effort was
// priced as "default" by the plan and silently replaced by the step
// default at run time; the plan hashed the full brief while the
// engine ran a 20,000-character truncation of it; rounds 0 and 999
// planned fine. Now plan, approval, and engine all consume THIS
// canonical form, and the approval binds its hash — what is approved
// is byte-for-byte what can run.
import { createHash } from "node:crypto";
import { EFFORTS } from "./models.js";
import { lastNonEmptyLine } from "./receipts.js";

// The one step a run may take from the owner instead of a helper
// (Dec 19, 2026): in Draft → Critique → Revise, the owner can supply
// the draft — "check the answer I'm already looking at" — and only
// the critique and revise lanes run.
export const SUPPLIED_DRAFT_RECIPE = "draft-critique-revise";
export const SUPPLIED_DRAFT_STEP = "draft";

export const PROVIDER_IDS = ["claude", "gemini", "codex"];
export const BRIEF_MAX_CHARS = 20000;
export const ATTACHMENT_PER_FILE_CHARS = 20000;
export const ATTACHMENT_TOTAL_CHARS = 60000;
export const ATTACHMENT_MAX_ENTRIES = 50;
export const MAX_BUDGET_SECS = 3600;

// One-line-safe label: collapse ALL whitespace (including newlines —
// an unsanitized ref used to inject fake prompt headers) and cap it.
export function sanitizeLabel(value, max = 300) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function canonicalAssignments(recipe, assignments) {
  if (assignments == null) assignments = {};
  if (typeof assignments !== "object" || Array.isArray(assignments)) {
    throw new Error("--assignments must be a JSON object keyed by step ID.");
  }
  const stepIds = new Set(recipe.steps.map((s) => s.id));
  for (const key of Object.keys(assignments)) {
    if (!stepIds.has(key)) {
      throw new Error(`Unknown step "${key}" in assignments — this workflow's steps are: ${[...stepIds].join(", ")}.`);
    }
  }
  const out = {};
  for (const step of recipe.steps) {
    const raw = assignments[step.id];
    const a = typeof raw === "string" ? { provider: raw } : (raw || {});
    if (typeof a !== "object" || Array.isArray(a)) {
      throw new Error(`Assignment for step "${step.id}" must be a provider name or an object like {"provider":"gemini","effort":"deep"}.`);
    }
    const provider = a.provider || step.provider;
    if (!PROVIDER_IDS.includes(provider)) {
      throw new Error(`Unknown helper "${provider}" for duty "${step.id}" — assignments must name a real helper (${PROVIDER_IDS.join(", ")}).`);
    }
    const effort = a.effort || step.effort || "balanced";
    if (!EFFORTS.includes(effort)) {
      throw new Error(`Unknown effort "${a.effort}" for duty "${step.id}" — effort must be one of: ${EFFORTS.join(", ")}.`);
    }
    out[step.id] = { provider, effort };
  }
  return out;
}

function canonicalSurface(stepId, declared) {
  if (declared == null) return null;
  const obj = typeof declared === "string" ? { label: declared } : declared;
  if (typeof obj !== "object" || Array.isArray(obj)) {
    throw new Error(`Surface for step "${stepId}" must be a label string or an object like {"label":"...","budgetSecs":300}.`);
  }
  const label = sanitizeLabel(obj.label, 300);
  if (!label) throw new Error(`Surface for step "${stepId}" needs a non-empty label.`);
  let fallback = null;
  if (obj.fallback != null) {
    const fb = typeof obj.fallback === "string" ? { label: obj.fallback } : obj.fallback;
    const fbLabel = sanitizeLabel(fb && fb.label, 300);
    if (!fbLabel) throw new Error(`Fallback surface for step "${stepId}" needs a non-empty label.`);
    fallback = { label: fbLabel, midRunInput: Boolean(fb.midRunInput) };
  }
  const budgetSecs = obj.budgetSecs == null ? 300 : Number(obj.budgetSecs);
  if (!Number.isFinite(budgetSecs) || budgetSecs < 1 || budgetSecs > MAX_BUDGET_SECS) {
    throw new Error(`budgetSecs for step "${stepId}" must be between 1 and ${MAX_BUDGET_SECS}.`);
  }
  return { label, midRunInput: Boolean(obj.midRunInput), fallback, budgetSecs };
}

function canonicalSurfaces(recipe, surfaces) {
  if (surfaces == null) return {};
  if (typeof surfaces !== "object" || Array.isArray(surfaces)) {
    throw new Error("--surfaces must be a JSON object keyed by step ID.");
  }
  const stepIds = new Set(recipe.steps.map((s) => s.id));
  for (const key of Object.keys(surfaces)) {
    if (!stepIds.has(key)) {
      throw new Error(`Unknown step "${key}" in surfaces — this workflow's steps are: ${[...stepIds].join(", ")}.`);
    }
  }
  const out = {};
  for (const step of recipe.steps) {
    const s = canonicalSurface(step.id, surfaces[step.id]);
    if (s) out[step.id] = s;
  }
  return out;
}

// Attachments are bound by HASH of the exact slice the helpers will
// receive (per-file cap, then the shared run budget, in order) — the
// approval covers the content without storing the content itself.
export function sliceAttachments(attachments) {
  let budget = ATTACHMENT_TOTAL_CHARS;
  return (attachments || []).map((a) => {
    const raw = a && a.content ? String(a.content) : null;
    let content = null;
    let truncated = false;
    if (raw) {
      const perFile = raw.slice(0, ATTACHMENT_PER_FILE_CHARS);
      content = perFile.slice(0, Math.max(0, budget));
      truncated = content.length < raw.length;
      budget -= content.length;
    }
    return { raw, content, truncated };
  });
}

function canonicalAttachments(attachments) {
  if (attachments == null) return [];
  if (!Array.isArray(attachments)) throw new Error("--attachments must be a JSON array.");
  if (attachments.length > ATTACHMENT_MAX_ENTRIES) {
    throw new Error(`Too many attachments: ${attachments.length}. At most ${ATTACHMENT_MAX_ENTRIES} per run.`);
  }
  const sliced = sliceAttachments(attachments);
  return attachments.map((a, i) => {
    const { content, truncated } = sliced[i];
    const raw = a && a.content ? String(a.content) : null;
    return {
      name: sanitizeLabel(a && a.name ? a.name : "attachment", 120) || "attachment",
      kind: ["file", "repo", "link", "text"].includes(a && a.kind) ? a.kind : "text",
      ref: a && a.ref ? sanitizeLabel(a.ref, 300) : null,
      size: raw ? raw.length : 0,
      sentChars: content ? content.length : 0,
      sha256: content ? createHash("sha256").update(content).digest("hex").slice(0, 16) : null,
      // The delivery receipt's tail (src/receipts.js): the last line
      // of the exact slice the helpers will receive, stored so the
      // receipt can be verified at record time from the plan alone.
      tailLine: content ? lastNonEmptyLine(content) : null,
      truncated,
    };
  });
}

// A draft the owner supplies instead of having a helper write it.
// Bound by hash like an attachment: the approval covers THIS draft,
// and record-lane re-checks the file against the hash before the
// critique lane may build on it.
function canonicalSuppliedDraft(recipe, suppliedDraft) {
  if (suppliedDraft == null) return null;
  if (!recipe || recipe.id !== SUPPLIED_DRAFT_RECIPE) {
    throw new Error(`An existing draft can only be supplied to the ${SUPPLIED_DRAFT_RECIPE} workflow — that is the one with a draft step to replace.`);
  }
  const content = suppliedDraft.content ? String(suppliedDraft.content) : "";
  if (!content.trim()) throw new Error("The supplied draft is empty — there is nothing to critique.");
  return {
    name: sanitizeLabel(suppliedDraft.name || "existing-draft", 120) || "existing-draft",
    size: content.length,
    sha256: createHash("sha256").update(content).digest("hex").slice(0, 16),
    tailLine: lastNonEmptyLine(content),
  };
}

export function canonicalizeRunInputs({ recipe, brief, assignments = null, surfaces = null, attachments = [], rounds = 1, live = false, suppliedDraft = null }) {
  if (!recipe) throw new Error("canonicalizeRunInputs needs a recipe.");
  if (!brief || !String(brief).trim()) throw new Error("A brief is required.");
  const briefTruncated = String(brief).length > BRIEF_MAX_CHARS;
  const canonBrief = String(brief).slice(0, BRIEF_MAX_CHARS);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > recipe.roundCap) {
    throw new Error(`Rounds must be a whole number between 1 and ${recipe.roundCap} (this workflow's cap).`);
  }
  return {
    recipeId: recipe.id,
    brief: canonBrief,
    briefTruncated,
    rounds,
    live: Boolean(live),
    assignments: canonicalAssignments(recipe, assignments),
    surfaces: canonicalSurfaces(recipe, surfaces),
    attachments: canonicalAttachments(attachments),
    suppliedDraft: canonicalSuppliedDraft(recipe, suppliedDraft),
  };
}

// Deterministic JSON: object keys sorted at every depth, so two
// independently built canonical forms of the same run hash identically.
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

export function manifestHash(canonical) {
  return createHash("sha256").update(stableStringify(canonical)).digest("hex");
}

// The plan id stays a short, showable reference to the canonical run.
// It identifies a plan; since round 4 it no longer AUTHORIZES anything
// (see src/approval.js) — authorization is the single-use token.
export function planIdFor(canonical) {
  return manifestHash(canonical).slice(0, 12);
}
