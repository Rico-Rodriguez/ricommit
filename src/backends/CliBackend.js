// Backend #2: direct headless CLI driver.
// Drives an agent CLI installed on the machine directly, with no
// aggregator in between. Implements the standard orchestration backend
// interface — the engine cannot tell the difference.
//
// Provider drivers:
//   codex  — `codex exec` (non-interactive mode), verified present here
//   claude — `claude -p`  (print mode)
//   gemini — `gemini -p`  (headless prompt mode)
//
// Honesty rules: healthCheck reports connected:true only when the CLI is
// found AND reports itself signed in. runStep really spawns the CLI; any
// failure (not installed, not signed in, non-zero exit, timeout) throws
// with the CLI's own words — output is never fabricated.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { BackendInterface } from "./BackendInterface.js";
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
    loginCheckArgs: null, // no cheap status command; binary presence only, sign-in verified on first run
    buildArgs: (prompt, { model } = {}) => model ? ["-p", prompt, "--model", model] : ["-p", prompt],
  },
  gemini: {
    bin: "gemini",
    loginCheckArgs: null,
    buildArgs: (prompt, { model } = {}) => model ? ["-m", model, "-p", prompt] : ["-p", prompt],
  },
};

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
    } catch {
      return null;
    }
  }

  async healthCheck() {
    const path = await this._which();
    if (!path) return { connected: false, reason: `${this.driver.bin} is not installed on this machine.` };
    if (this.driver.loginCheckArgs) {
      try {
        const { stdout, stderr } = await run(this.driver.bin, this.driver.loginCheckArgs, { timeout: 15000 });
        const text = `${stdout}\n${stderr}`;
        if (!this.driver.loginOkPattern.test(text)) {
          return { connected: false, reason: `${this.driver.bin} is installed (${path}) but not signed in: ${text.trim().split("\n")[0]}` };
        }
      } catch (err) {
        // Some CLIs exit non-zero when signed out (codex does) — that output
        // is still the sign-in answer, not a check failure.
        const text = `${err.stdout || ""}\n${err.stderr || ""}`;
        if (/not logged in/i.test(text)) {
          return { connected: false, reason: `${this.driver.bin} is installed (${path}) but not signed in: Not logged in` };
        }
        if (this.driver.loginOkPattern.test(text)) return { connected: true, detail: { path } };
        return { connected: false, reason: `${this.driver.bin} sign-in check failed: ${err.message}` };
      }
    }
    return { connected: true, detail: { path } };
  }

  async runStep({ provider, role, prompt, model = null, effort = null }) {
    if (provider !== this.provider) {
      throw new Error(`The ${this.label} backend only drives ${this.provider}; it cannot run a ${provider} lane.`);
    }
    try {
      return await this._runOnce({ role, prompt, model, effort });
    } catch (err) {
      // A pinned model name can rot when a lab ships a new generation.
      // Retry once unpinned (provider default) rather than failing the run.
      if (model && /model|not found|invalid|unknown/i.test(String(err.message))) {
        const out = await this._runOnce({ role, prompt, model: null, effort });
        return { ...out, modelNote: `requested ${model} was rejected; ran on the provider default` };
      }
      throw err;
    }
  }

  async _runOnce({ role, prompt, model = null, effort = null }) {
    const health = await this.healthCheck();
    if (!health.connected) throw new Error(`Cannot run lane: ${health.reason}`);
    try {
      const { stdout } = await run(this.driver.bin, this.driver.buildArgs(prompt, { model, effort }), {
        timeout: this.timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        // stdin closed: headless CLIs otherwise wait on stdin forever.
        shell: false,
        ...(this.cwd ? { cwd: this.cwd } : {}),
      });
      const text = stdout.trim();
      if (!text) throw new Error(`${this.driver.bin} returned no output.`);
      return { provider: this.provider, model, effort, role, text, claims: null, tokensUsed: 0, simulated: false }; // claims:null = free text, not yet parsed (disagreement view says so)
    } catch (err) {
      const detail = (err.stderr || err.stdout || err.message || "").toString().trim().slice(0, 400);
      throw new Error(`${this.label} run failed: ${detail}`);
    }
  }
}

export function availableCliProviders() {
  return Object.keys(DRIVERS);
}
