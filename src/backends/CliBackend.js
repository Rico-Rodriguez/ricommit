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
    buildArgs: (prompt, { model } = {}) => model ? ["-p", prompt, "--model", model] : ["-p", prompt],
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
    try {
      const r = await run(this.driver.bin, this.driver.loginCheckArgs, { timeout: 15000 });
      out = `${r.stdout || ""}\n${r.stderr || ""}`;
    } catch (e) {
      out = `${e.stdout || ""}\n${e.stderr || ""}`;
      if (!out.trim()) return { connected: false, reason: `Could not verify ${this.provider} sign-in (${String(e.message).slice(0, 80)}).` };
    }
    // Negation FIRST — "Not logged in" contains "logged in" (round-2 fix:
    // the success path used to match its own negation).
    if (/not logged in/i.test(out)) return { connected: false, reason: `${this.provider} is installed but not signed in.` };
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
        if (!MODEL_REJECTED.test(e.message)) throw e;
      }
    }
    const r = await this._runOnce({ model: null, effort: effort || "balanced", role, prompt });
    r.modelNote = `Requested ${tier.class} class; the pinned name was rejected, so this lane ran on the provider default model. The class label records the request, not a verified model.`;
    return r;
  }

  async _runOnce({ model, effort, role, prompt }) {
    try {
      const { stdout } = await run(this.driver.bin, this.driver.buildArgs(prompt, { model, effort }), {
        timeout: this.timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        shell: false,
        ...(this.cwd ? { cwd: this.cwd } : {}),
      });
      const text = stdout.trim();
      if (!text) throw new Error(`${this.driver.bin} returned no output.`);
      return {
        provider: this.provider, model, effort, role, text,
        claims: null, // free text, not yet parsed — the disagreement view says so
        tokensUsed: Math.max(1, Math.ceil(text.length / 4)), // rough size estimate; these CLIs do not report usage here
        simulated: false,
      };
    } catch (err) {
      const detail = (err.stderr || err.stdout || err.message || "").toString().trim().slice(0, 400);
      throw new Error(`${this.label} run failed: ${detail}`);
    }
  }
}

export function availableCliProviders() {
  return Object.keys(DRIVERS);
}
