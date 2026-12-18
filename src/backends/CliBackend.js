// Backend #2: direct headless CLI driver.
// Drives an agent CLI installed on the machine directly, with no
// aggregator in between. Implements the standard orchestration backend
// interface. One instance drives ONE provider; the RoutingBackend
// multiplexes instances so mixed-provider recipes run live.
//
// Provider drivers:
//   codex  — `codex exec` (non-interactive, read-only sandbox)
//   claude — `claude -p`  (print mode)
//   gemini — `gemini -p`  (headless prompt mode)
//
// Honesty rules: healthCheck reports connected:true only when the CLI is
// found AND verifiably signed in. Providers without a cheap login probe
// report `unverified` — installed, sign-in proven by the first real run,
// never assumed. runStep really spawns the CLI; failures throw with the
// CLI's own words — output is never fabricated.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { BackendInterface } from "./BackendInterface.js";
import { modelFor, candidatesFor } from "../models.js";
import { parseClaims, CLAIMS_INSTRUCTION } from "../claims.js";
const run = promisify(execFile);

const DRIVERS = {
  codex: {
    bin: "codex",
    loginCheckArgs: ["login", "status"],
    loginOkPattern: /logged in/i,
    buildArgs: (prompt, { model, effort } = {}) => {
      const args = ["exec", "--skip-git-repo-check", "-s", "read-only"];
      if (model) args.push("-m", model);
      const reasoning = { quick: "low", balanced: "medium", deep: "high" }[effort];
      if (reasoning) args.push("-c", `model_reasoning_effort=${reasoning}`);
      args.push(prompt);
      return args;
    },
  },
  claude: {
    bin: "claude",
    loginCheckArgs: null, // no cheap status command; sign-in verified on first run
    viaStdin: true, // prompt travels on stdin, not argv (no process-listing exposure, no argv size cap)
    buildArgs: (_prompt, { model } = {}) => model ? ["-p", "--model", model] : ["-p"],
  },
  gemini: {
    bin: "gemini",
    loginCheckArgs: null,
    buildArgs: (prompt, { model } = {}) => model ? ["-m", model, "-p", prompt] : ["-p", prompt],
  },
};

const MODEL_REJECTED = /unknown model|model[^\n]{0,40}not found|invalid model|no such model/i;

export class CliBackend extends BackendInterface {
  constructor(provider = "codex", { timeoutMs = 300000, cwd = null } = {}) {
    super();
    if (!DRIVERS[provider]) throw new Error(`No CLI driver for provider: ${provider}`);
    this.name = `cli-${provider}`;
    this.label = `${provider} CLI (direct)`;
    this.provider = provider;
    this.driver = DRIVERS[provider];
    this.timeoutMs = timeoutMs;
    this.cwd = cwd; // when set, helper CLIs run inside the user's project/repo
  }

  async _which() {
    try {
      const { stdout } = await run("which", [this.driver.bin]);
      return stdout.trim() || null;
    } catch { return null; }
  }

  async healthCheck() {
    const bin = await this._which();
    if (!bin) return { connected: false, reason: `${this.driver.bin} is not installed on this machine.` };
    if (!this.driver.loginCheckArgs) {
      // Round-2 audit fix: binary presence is NOT a verified sign-in.
      return { connected: false, unverified: true, reason: `${this.driver.bin} is installed; its sign-in is verified on the first real run, not assumed.` };
    }
    let out = "";
    let probeOk = true;
    try {
      const r = await run(this.driver.bin, this.driver.loginCheckArgs, { timeout: 15000 });
      out = `${r.stdout || ""}\n${r.stderr || ""}`;
    } catch (e) {
      probeOk = false;
      out = `${e.stdout || ""}\n${e.stderr || ""}`;
    }
    // Round-3 fixes: a FAILED probe can never certify a sign-in, and the
    // negation covers phrasings like "Not currently logged in" (the
    // round-2 regex required the exact words "not logged in").
    const negated = /not\b[^.\n]{0,30}logged in|logged out|not authenticated|unauthenticated/i.test(out);
    if (!probeOk) return { connected: false, reason: `${this.provider} sign-in could not be verified (probe failed${negated ? ": not signed in" : ""}).` };
    if (negated) return { connected: false, reason: `${this.provider} is installed but not signed in.` };
    if (this.driver.loginOkPattern.test(out)) return { connected: true, detail: out.trim().slice(0, 120) };
    return { connected: false, reason: `Could not verify ${this.provider} sign-in.` };
  }

  async runStep({ provider, model, effort, role, prompt }) {
    if (provider !== this.provider) throw new Error(`CliBackend(${this.provider}) only drives ${this.provider}; it cannot run a ${provider} lane.`);
    const bin = await this._which();
    if (!bin) throw new Error(`${this.driver.bin} is not installed on this machine.`);
    if (this.driver.loginCheckArgs) {
      const health = await this.healthCheck();
      if (!health.connected) throw new Error(health.reason || `${this.provider} is not signed in.`);
    }
    const tier = modelFor(provider, effort || "balanced");
    // Try the class's candidate names IN ORDER (round-2 fix: the list was
    // dead code — only the first guess was ever attempted), then ONE
    // unpinned attempt on the provider default. The fallback retry now
    // triggers only on a genuine model-rejection message, not on any
    // error containing the word "model" or "invalid".
    const candidates = [...new Set([model, ...candidatesFor(provider, effort || "balanced")].filter(Boolean))];
    let lastErr = null;
    for (const m of candidates) {
      try { return await this._runOnce({ model: m, effort: effort || "balanced", role, prompt }); }
      catch (e) {
        lastErr = e;
        // Round-3 fix: classify on the CLI's own stderr/stdout ONLY.
        // Node's execFile error message embeds the full command line —
        // including the user's brief — so testing it let brief text
        // trigger (or block) the model fallback.
        if (!MODEL_REJECTED.test(String(e.diagnostic || ""))) throw e;
      }
    }
    const r = await this._runOnce({ model: null, effort: effort || "balanced", role, prompt });
    r.modelNote = `Requested ${tier.class} class; the pinned name was rejected, so this lane ran on the provider default model. The class label records the request, not a verified model.`;
    return r;
  }

  async _runOnce({ model, effort, role, prompt }) {
    try {
      const fullPrompt = prompt + CLAIMS_INSTRUCTION;
      const { stdout } = await run(this.driver.bin, this.driver.buildArgs(fullPrompt, { model, effort }), {
        timeout: this.timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        shell: false,
        // Live-run fix (Dec 18, first Door-1 run): argv-mode drivers must
        // get stdin CLOSED. codex exec reads additional input from stdin
        // whenever it is a pipe, and Node's default leaves the pipe open —
        // the lane hung until timeout. `input: ""` proved unreliable
        // through the PC's shim/interop path (second live attempt failed
        // identically), so argv drivers get stdio "ignore" for stdin —
        // no pipe exists at all. Verified approach: direct shell test
        // with stdin closed answered in ~11s.
        ...(this.driver.viaStdin ? { input: fullPrompt } : { stdio: ["ignore", "pipe", "pipe"] }),
        ...(this.cwd ? { cwd: this.cwd } : {}),
      });
      const raw = stdout.trim();
      if (!raw) throw new Error(`${this.driver.bin} returned no output.`);
      // Live lanes are asked for a structured claims block; when it
      // parses, the disagreement view works on real runs. When it does
      // not, claims stays null — reported as unparsed, never as agreement.
      const { text, claims } = parseClaims(raw);
      return {
        provider: this.provider, model, effort, role, text,
        claims,
        tokensUsed: Math.max(1, Math.ceil(text.length / 4)), // rough size estimate; these CLIs do not report usage here
        simulated: false,
      };
    } catch (err) {
      // Diagnostic = the CLI's own output only. err.message can embed the
      // command line (and with it the prompt/brief) — never propagate it.
      const diagnostic = (err.stderr || err.stdout || "").toString().trim().slice(0, 400);
      const e2 = new Error(`${this.label} run failed: ${diagnostic || `exit code ${err.code ?? "unknown"}`}`);
      e2.diagnostic = diagnostic;
      throw e2;
    }
  }
}

export function availableCliProviders() {
  return Object.keys(DRIVERS);
}
