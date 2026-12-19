#!/usr/bin/env node
// Thin command-line entry for host agents.
//
//   node bin/ricommit.mjs health
//   node bin/ricommit.mjs run <recipe-id> --brief "..." [--assignments '<json>']
//
// stdout is always one JSON object. A run exits non-zero when the engine
// throws, the arguments are invalid, or the run ends failed/capped.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runRecipe } from "../src/engine.js";
import { RECIPES, getRecipe } from "../src/recipes.js";
import { SimulatedBackend, backendReport, selectBackend } from "../src/backends/index.js";
import { DecisionLog } from "../src/decisionLog.js";
import { buildPlan } from "../src/plan.js";
import { loadVerifications, recordVerification } from "../src/verify.js";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

// Accept the shortened name as an alias, but report the canonical ID.
const RECIPE_ALIASES = new Map([
  ["research-synthesis", "research-second-synthesis"],
]);

function print(value) {
  console.log(JSON.stringify(value, null, 2));
}

function fail(error, extra = {}) {
  print({
    ok: false,
    status: "error",
    error: error instanceof Error ? error.message : String(error),
    ...extra,
  });
  process.exitCode = 1;
}

function usage() {
  return {
    usage: [
      "node bin/ricommit.mjs health",
      "node bin/ricommit.mjs verify --surface \"<surface label>\" --provider <codex|claude|gemini> --state <connected|not-signed-in|unreachable|blocked> [--note \"...\"]",
      "node bin/ricommit.mjs plan <recipe-id> --brief \"...\" [--assignments '<json>'] [--rounds <n>] [--demo]",
      "node bin/ricommit.mjs run <recipe-id> --brief \"...\" --approved <plan-id> [--assignments '<json>'] [--rounds <n>] [--attachments '<json>'] [--demo]",
    ],
    recipes: RECIPES.map(({ id, name, roundCap }) => ({ id, name, roundCap })),
    recipeAliases: Object.fromEntries(RECIPE_ALIASES),
  };
}

function parseJsonFlag(name, value) {
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Error(`--${name} must be valid JSON: ${error.message}`);
  }
}

function parseRunArgs(args) {
  const positional = [];
  const options = {
    brief: null,
    assignments: null,
    attachments: [],
    rounds: 1,
    demo: false,
    approved: null,
    surfaces: null,
    acceptMidRunInput: false,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }

    const equals = arg.indexOf("=");
    const name = arg.slice(2, equals === -1 ? undefined : equals);
    let value = equals === -1 ? null : arg.slice(equals + 1);

    if (name === "demo") {
      if (value !== null) throw new Error("--demo does not take a value.");
      options.demo = true;
      continue;
    }

    if (name === "accept-mid-run-input") {
      if (value !== null) throw new Error("--accept-mid-run-input does not take a value.");
      options.acceptMidRunInput = true;
      continue;
    }

    if (!["brief", "assignments", "attachments", "rounds", "approved", "surfaces"].includes(name)) {
      throw new Error(`Unknown option: --${name}`);
    }
    if (value === null) {
      value = args[++i];
      if (value === undefined) throw new Error(`--${name} requires a value.`);
    }

    if (name === "brief") options.brief = value;
    if (name === "approved") options.approved = value;
    if (name === "surfaces") {
      const parsed = parseJsonFlag(name, value);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("--surfaces must be a JSON object keyed by step ID.");
      }
      options.surfaces = parsed;
    }
    if (name === "rounds") {
      if (!/^\d+$/.test(value)) throw new Error("--rounds must be a whole number of at least 1.");
      options.rounds = Number(value);
    }
    if (name === "assignments") {
      const parsed = parseJsonFlag(name, value);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("--assignments must be a JSON object keyed by step ID.");
      }
      options.assignments = parsed;
    }
    if (name === "attachments") {
      const parsed = parseJsonFlag(name, value);
      if (!Array.isArray(parsed)) throw new Error("--attachments must be a JSON array.");
      options.attachments = parsed;
    }
  }

  if (positional.length !== 1) {
    throw new Error("Run requires exactly one recipe ID.");
  }
  if (!options.brief || !options.brief.trim()) {
    throw new Error("--brief is required.");
  }

  const requestedRecipeId = positional[0];
  const recipeId = RECIPE_ALIASES.get(requestedRecipeId) || requestedRecipeId;
  if (!getRecipe(recipeId)) {
    throw new Error(`Unknown recipe: ${requestedRecipeId}`);
  }
  return { recipeId, requestedRecipeId, ...options };
}

function laneOutput(lane, claimLane, fallbackSimulated) {
  const claims = Array.isArray(claimLane?.claims)
    ? claimLane.claims
    : (Array.isArray(lane.claims) ? lane.claims : null);
  return {
    stepId: lane.stepId ?? null,
    round: lane.round ?? 1,
    role: lane.role ?? null,
    provider: lane.provider ?? null,
    model: lane.model ?? null,
    modelClass: lane.modelClass ?? null,
    ...(lane.modelNote ? { modelNote: lane.modelNote } : {}),
    effort: lane.effort ?? null,
    text: lane.text ?? "",
    claims,
    claimCount: claims ? claims.length : (lane.claimCount ?? 0),
    tokensUsed: lane.tokensUsed ?? 0,
    simulated: lane.simulated ?? fallbackSimulated,
  };
}

function normalizeResult(result, { backend, live, backendHealth }) {
  const claimLanes = Array.isArray(result.laneClaims) ? result.laneClaims : result.lanes || [];
  const claimByLane = new Map(
    claimLanes.map((lane) => [`${lane.stepId ?? ""}:${lane.round ?? 1}`, lane]),
  );
  const lanes = (result.lanes || []).map((lane) => laneOutput(
    lane,
    claimByLane.get(`${lane.stepId ?? ""}:${lane.round ?? 1}`),
    backend.name === "simulated",
  ));

  return {
    ok: result.status === "completed",
    command: "run",
    status: result.status,
    live,
    mode: result.mode || backend.name,
    backend: result.backend || backend.name,
    backendLabel: backend.label,
    backendHealth,
    recipeId: result.recipeId,
    recipeName: result.recipeName || getRecipe(result.recipeId)?.name || null,
    brief: result.brief ?? null,
    ...(result.briefTruncated !== undefined ? { briefTruncated: result.briefTruncated } : {}),
    roundsRun: result.roundsRun ?? 0,
    roundCap: result.roundCap ?? getRecipe(result.recipeId)?.roundCap ?? null,
    lanes,
    disagreements: result.disagreements || [],
    agreements: result.agreements || [],
    disagreementNote: result.disagreementNote ?? null,
    synthesis: result.synthesis || "",
    tokensUsed: result.tokensUsed || 0,
    attachments: result.attachments || [],
    estimate: result.estimate || null,
    finishedAt: result.finishedAt || null,
    ...(result.error ? { error: result.error } : {}),
    ...(result.message ? { message: result.message } : {}),
    ...(result.failedStepId ? { failedStepId: result.failedStepId } : {}),
    ...(result.partial !== undefined ? { partial: result.partial } : {}),
  };
}

async function addToDecisionLog(result, output) {
  const logFile = process.env.RICOMMIT_DECISIONS_FILE || join(repoRoot, "data", "decisions.json");
  const log = new DecisionLog(logFile);
  const entry = await log.add({
    brief: result.brief,
    recipeName: result.recipeName,
    recommendations: (result.laneClaims || []).map((lane) => ({
      provider: lane.provider,
      role: lane.role,
      summary: (lane.claims || []).map((claim) => `${claim.topic}: ${claim.stance}`).join("; ") || (lane.text || "").slice(0, 160),
    })),
    synthesis: result.synthesis,
    disagreements: result.disagreements,
    plan: result.plan || null,
  });
  output.decisionId = entry.id;
  output.decisionLog = logFile;
}

async function health() {
  const selected = await selectBackend();
  print({
    ok: true,
    command: "health",
    live: selected.live,
    mode: selected.live ? "live" : "demo",
    backend: selected.backend.name,
    backendLabel: selected.backend.label,
    health: selected.health,
    backends: await backendReport(),
  });
}

async function selectFor(options) {
  if (options.demo) {
    const backend = new SimulatedBackend();
    return { backend, live: false, backendHealth: await backend.healthCheck() };
  }
  const selected = await selectBackend();
  return { backend: selected.backend, live: selected.live, backendHealth: selected.health };
}

// Pre-flight: print the plan and stop. Nothing runs from here — the host
// agent shows the plan to the user and only calls `run` with the plan's
// id in --approved after the user says yes. Owner's rule: every run,
// no exceptions.
// Step 0b, recorded: the host checks a surface on the machine where it
// lives and attests the result here. Plans staffed on declared surfaces
// refuse to build without a fresh "connected" record (see src/plan.js).
function verifyFile() {
  return process.env.RICOMMIT_VERIFICATIONS_FILE || join(repoRoot, "data", "verifications.json");
}

async function verify(args) {
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const rec = recordVerification(verifyFile(), {
    surface: get("--surface"),
    provider: get("--provider"),
    state: get("--state"),
    note: get("--note"),
  });
  print({ ok: true, command: "verify", recorded: rec });
}

async function plan(args) {
  const options = parseRunArgs(args);
  const { backend, live } = await selectFor(options);
  const p = buildPlan({
    recipeId: options.recipeId,
    brief: options.brief,
    assignments: options.assignments,
    rounds: options.rounds,
    live,
    backendLabel: backend.label,
    surfaces: options.surfaces,
    verifications: loadVerifications(verifyFile()),
    requireVerification: !options.demo && Boolean(options.surfaces),
  });
  if (p.status === "verification_required") {
    print({ ok: false, command: "plan", ...p });
    process.exitCode = 1;
    return;
  }
  print({ ok: true, command: "plan", plan: p });
}

async function run(args) {
  const options = parseRunArgs(args);
  const { backend, live, backendHealth } = await selectFor(options);

  // Approval gate: recompute the plan from THIS invocation's arguments
  // and require the --approved token to match it exactly. Approving one
  // plan can never authorize a different job, helpers, or rounds.
  const p = buildPlan({
    recipeId: options.recipeId,
    brief: options.brief,
    assignments: options.assignments,
    rounds: options.rounds,
    live,
    backendLabel: backend.label,
    surfaces: options.surfaces,
    verifications: loadVerifications(verifyFile()),
    requireVerification: !options.demo && Boolean(options.surfaces),
  });
  if (p.status === "verification_required") {
    print({ ok: false, command: "run", ...p });
    process.exitCode = 1;
    return;
  }
  if (options.approved !== p.planId) {
    print({
      ok: false,
      status: "approval_required",
      error: "This run has not been approved. Show the user this plan and run again with --approved <planId> only after they say yes.",
      plan: p,
    });
    process.exitCode = 1;
    return;
  }

  // Mid-run-input gate (hardened Dec 18, 2026): a plan whose lanes need
  // the user again mid-run breaks the product's one promise — approve
  // once, then hands off. Such a plan runs only when the user was told
  // (the plan lines carry the warning) and explicitly accepted it,
  // which the host records by passing --accept-mid-run-input.
  if (p.hasMidRunInput && !options.acceptMidRunInput) {
    print({
      ok: false,
      status: "mid_run_input_not_accepted",
      error: "This plan includes a surface that needs the user again mid-run. Show the user the plan's warning line; only re-run with --accept-mid-run-input after they explicitly accept being pulled back in. Prefer re-staffing the duty to a surface that runs hands-off.",
      plan: p,
    });
    process.exitCode = 1;
    return;
  }

  const result = await runRecipe({
    recipeId: options.recipeId,
    brief: options.brief,
    backend,
    requestedRounds: options.rounds,
    assignments: options.assignments,
    attachments: options.attachments,
  });

  result.plan = { planId: p.planId, lanes: p.lanes };
  const output = normalizeResult(result, { backend, live, backendHealth });
  output.plan = result.plan;
  if (options.requestedRecipeId !== options.recipeId) {
    output.requestedRecipeId = options.requestedRecipeId;
  }

  if (result.status === "completed") {
    try {
      await addToDecisionLog(result, output);
    } catch (error) {
      output.decisionLogError = error instanceof Error ? error.message : String(error);
    }
  }

  print(output);
  if (result.status !== "completed") process.exitCode = 1;
}

try {
  const [command, ...args] = process.argv.slice(2);
  if (command === "health" && args.length === 0) {
    await health();
  } else if (command === "verify") {
    await verify(args);
  } else if (command === "plan") {
    await plan(args);
  } else if (command === "run") {
    await run(args);
  } else if (command === "help" || command === "--help" || command === "-h") {
    print({ ok: true, command: "help", ...usage() });
  } else {
    fail(new Error(command ? `Unknown command: ${command}` : "A command is required."), usage());
  }
} catch (error) {
  fail(error, usage());
}
