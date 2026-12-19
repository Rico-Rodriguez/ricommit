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

import { spawn } from "node:child_process";
import { BackendInterface } from "./BackendInterface.js";
import { modelFor, candidatesFor } from "../models.js";
import { parseClaims, CLAIMS_INSTRUCTION } from "../claims.js";

// Hard-timeout process runner (Dec 18 first-time-run fix).
// promisify(execFile) + timeout is NOT enough: when a helper is a shim
// whose grandchild keeps the stdout/stderr pipes open after the shim is
// killed (the PC's wedged WSL->Windows interop did exactly this), the
// execFile promise never settles — the health check hung forever and
// could not even report "blocked". This runner settles on its own
// clock: on timeout it SIGKILLs the child and rejects immediately,
// without waiting for pipe EOF or process close.
export function runHard(bin, args, { timeoutMs = 15000, input = null, stdinIgnore = false, cwd = null } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      shell: false,
      // Detached (own process group) on POSIX so a timeout can kill the
      // whole tree — a shim's grandchild used to survive the kill and
      // keep spending (or holding pipes) after the lane was declared
      // dead (round-4 self-audit fix).
      ...(process.platform !== "win32" ? { detached: true } : {}),
      stdio: [stdinIgnore ? "ignore" : "pipe", "pipe", "pipe"],
      ...(cwd ? { cwd } : {}),
    });
    let stdout = "", stderr = "", settled = false;
    const settle = (fn, val) => { if (!settled) { settled = true; clearTimeout(timer); fn(val); } };
    const timer = setTimeout(() => {
      try {
        if (process.platform !== "win32" && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch { try { child.kill("SIGKILL"); } catch {} }
      const e = new Error(`${bin} timed out after ${timeoutMs}ms`);
      e.code = "RICOMMIT_TIMEOUT"; e.stdout = stdout; e.stderr = stderr; e.timedOut = true;
      settle(reject, e);
    }, timeoutMs);
    child.stdout?.on("data", (d) => { stdout += d; if (stdout.length > 4 * 1024 * 1024) stdout = stdout.slice(-4 * 1024 * 1024); });
    child.stderr?.on("data", (d) => { stderr += d; if (stderr.length > 4 * 1024 * 1024) stderr = stderr.slice(-4 * 1024 * 1024); });
    child.on("error", (e) => { e.stdout = stdout; e.stderr = stderr; settle(reject, e); });
    child.on("close", (code) => {
      if (code === 0) settle(resolve, { stdout, stderr });
      else { const e = new Error(`${bin} exited with code ${code}`); e.code = code; e.stdout = stdout; e.stderr = stderr; settle(reject, e); }
    });
    if (!stdinIgnore && child.stdin) {
      child.stdin.on("error", () => {});
      if (input != null) child.stdin.write(input);
      child.stdin.end();
    }
  });
}
const run = (bin, args, opts = {}) => runHard(bin, args, { timeoutMs: opts.timeout ?? 15000, input: opts.input ?? null, stdinIgnore: Array.isArray(opts.stdio) && opts.stdio[0] === "ignore", cwd: opts.cwd ?? null });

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
  constructor(provider = "codex", { timeoutMs = 300000, probeTimeoutMs = 15000, cwd = null } = {}) {
    super();
    if (!DRIVERS[provider]) throw new Error(`No CLI driver for provider: ${provider}`);
    this.name = `cli-${provider}`;
    this.label = `${provider} CLI (direct)`;
    this.provider = provider;
    this.driver = DRIVERS[provider];
    this.timeoutMs = timeoutMs;
    this.probeTimeoutMs = probeTimeoutMs;
    this.cwd = cwd; // when set, helper CLIs run inside the user's project/repo
  }

  async _which() {
    try {
      // Cross-platform resolver (round-4 fix): POSIX `which` does not
      // exist on plain Windows; `where` is its counterpart there.
      const { stdout } = await run(process.platform === "win32" ? "where" : "which", [this.driver.bin]);
      return stdout.trim().split("\n")[0].trim() || null;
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
    let probeTimedOut = false;
    try {
      const r = await run(this.driver.bin, this.driver.loginCheckArgs, { timeout: this.probeTimeoutMs });
      out = `${r.stdout || ""}\n${r.stderr || ""}`;
    } catch (e) {
      probeOk = false;
      probeTimedOut = !!e.timedOut;
      out = `${e.stdout || ""}\n${e.stderr || ""}`;
    }
    if (probeTimedOut) return { connected: false, blocked: true, reason: `${this.provider} did not answer its sign-in check within ${Math.round(this.probeTimeoutMs / 1000)}s — the helper or the bridge to it is unreachable right now, not verified signed out.` };
    // Round-3 fixes: a FAILED probe can never certify a sign-in, and the
    // negation covers phrasings like "Not currently logged in" (the
    // round-2 regex required the exact words "not logged in").
    // Round-4: also catch "never logged in", "logged in: false",
    // "no longer logged in", "previously logged in" — the bare
    // /logged in/ positive used to certify all of them.
    const negated = /not\b[^.\n]{0,30}logged in|logged out|not authenticated|unauthenticated|never logged in|no longer logged in|previously logged in|logged in\s*[:=]\s*false/i.test(out);
    if (!probeOk) return { connected: false, reason: `${this.provider} sign-in could not be verified (probe failed${negated ? ": not signed in" : ""}).` };
    if (negated) return { connected: false, reason: `${this.provider} is installed but not signed in.` };
    if (this.driver.loginOkPattern.test(out)) return { connected: true, detail: out.trim().slice(0, 120) };
    return { connected: false, reason: `Could not verify ${this.provider} sign-in.` };
  }

  async runStep({ provider, model, effort, role, prompt, timeoutMs = null }) {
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
    // unpinned attempt on the provider default. The fallback retry
    // triggers only on a genuine model-rejection message.
    //
    // Round-4 self-audit fixes: all attempts share ONE per-step
    // deadline (the lane's approved budget — a 3-candidate lane used
    // to be able to burn 3x the budget in sequence); rejection is
    // classified on the CLI's STDERR only (stdout can carry echoed
    // prompt text, which used to trigger false fallbacks); the
    // modelNote is attached only when a pinned name was actually
    // attempted and rejected (Codex, which never pins, used to get a
    // false "the pinned name was rejected" note); and tokens spent on
    // failed attempts are counted, not dropped.
    const budgetMs = timeoutMs || this.timeoutMs;
    const deadline = Date.now() + budgetMs;
    const candidates = [...new Set([model, ...candidatesFor(provider, effort || "balanced")].filter(Boolean))];
    let spentOnFailures = 0;
    let attempts = 0;
    let rejectedPin = null;
    for (const m of candidates) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(`${this.label} run failed: step budget of ${Math.round(budgetMs / 1000)}s exhausted across model attempts`);
      try {
        attempts++;
        const r = await this._runOnce({ model: m, effort: effort || "balanced", role, prompt, timeoutMs: remaining });
        r.tokensUsed += spentOnFailures;
        if (attempts > 1 || rejectedPin) {
          r.modelNote = `Requested ${tier.class} class; ${rejectedPin ? `the pinned name "${rejectedPin}" was rejected, so ` : ""}this lane ran on "${m}" after ${attempts} attempt(s). The class label records the request, not a verified model.`;
        }
        return r;
      } catch (e) {
        spentOnFailures += e.partialTokens || 0;
        if (!MODEL_REJECTED.test(String(e.stderrText || ""))) throw e;
        rejectedPin = m;
      }
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`${this.label} run failed: step budget of ${Math.round(budgetMs / 1000)}s exhausted across model attempts`);
    attempts++;
    const r = await this._runOnce({ model: null, effort: effort || "balanced", role, prompt, timeoutMs: remaining });
    r.tokensUsed += spentOnFailures;
    if (rejectedPin) {
      r.modelNote = `Requested ${tier.class} class; the pinned name "${rejectedPin}" was rejected, so this lane ran on the provider default model. The class label records the request, not a verified model.`;
    }
    return r;
  }

  async _runOnce({ model, effort, role, prompt, timeoutMs = null }) {
    try {
      const fullPrompt = prompt + CLAIMS_INSTRUCTION;
      const { stdout } = await run(this.driver.bin, this.driver.buildArgs(fullPrompt, { model, effort }), {
        timeout: timeoutMs || this.timeoutMs,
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
      // A hard timeout is our own runner's verdict, not CLI output, and is
      // safe (and necessary) to name: a hung lane must say it hung.
      const diagnostic = err.timedOut
        ? `timed out after ${Math.round((timeoutMs || this.timeoutMs) / 1000)}s — helper unreachable or hung`
        : (err.stderr || err.stdout || "").toString().trim().slice(0, 400);
      const e2 = new Error(`${this.label} run failed: ${diagnostic || `exit code ${err.code ?? "unknown"}`}`);
      e2.diagnostic = diagnostic;
      // Round-4: model-rejection classification reads STDERR only
      // (stdout may echo the prompt, whose text used to trigger false
      // fallbacks), and partial output still counts toward usage.
      e2.stderrText = (err.stderr || "").toString();
      e2.partialTokens = Math.ceil(((err.stdout || "").toString().length) / 4);
      throw e2;
    }
  }
}

export function availableCliProviders() {
  return Object.keys(DRIVERS);
}
