// Setup wizard detection. Honest states only: a helper is "ready" only when
// its program is actually found on this machine; sign-in can only be marked
// verified after a live backend health check passes.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);

async function which(cmd) {
  try {
    // Bounded (Astra audit fix, Dec 21, 2026): execFile's default
    // timeout is none, so a wedged resolver could hang setup forever.
    const { stdout } = await run(process.platform === "win32" ? "where" : "which", [cmd], { timeout: 10000 });
    return stdout.trim().split("\n")[0].trim() || null;
  } catch {
    return null;
  }
}

export async function detectSetup(backend) {
  const [claude, gemini, codex] = await Promise.all([
    which("claude"), which("gemini"), which("codex"),
  ]);
  const health = backend ? await backend.healthCheck() : { connected: false, reason: "Not checked." };
  // Round-4 self-audit fix: sign-in state is PER PROVIDER. One helper
  // being verified used to mark all three "verified through the
  // connected backend" — including helpers not even installed. The
  // router's health detail carries each provider's own state; use it.
  const detail = health.detail || null;
  const signInFor = (id) => {
    if (detail && detail[id]) {
      if (detail[id].connected) return "verified (sign-in check passed)";
      if (detail[id].unverified) return "installed — sign-in not yet verified";
      return "not verified";
    }
    return health.connected && backend && backend.provider === id ? "verified (sign-in check passed)" : "not verified";
  };
  const helpers = [
    { id: "claude", name: "Claude", found: Boolean(claude), path: claude, signIn: signInFor("claude") },
    { id: "gemini", name: "Gemini", found: Boolean(gemini), path: gemini, signIn: signInFor("gemini") },
    { id: "codex", name: "Codex", found: Boolean(codex), path: codex, signIn: signInFor("codex") },
  ];
  return {
    connection: { connected: health.connected, reason: health.connected ? "A helper connection is verified." : health.reason },
    helpers,
    mode: health.connected ? "live" : "simulated",
    setupComplete: health.connected && helpers.some((h) => h.found),
    nextSteps: [
      ...helpers.filter((h) => !h.found).map((h) => `Install and sign in to ${h.name} — Ricommit detected it is not on this machine yet.`),
      ...(health.connected ? [] : ["Sign in to one helper on this machine (or connect a liaison agent) so lanes can be verified before any run claims to be live."]),
    ],
  };
}
