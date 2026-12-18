// Setup wizard detection. Honest states only: a helper is "ready" only when
// its program is actually found on this machine; sign-in can only be marked
// verified after a live T3 Code capabilities check passes.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);

async function which(cmd) {
  try {
    const { stdout } = await run("which", [cmd]);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

export async function detectSetup(backend) {
  const [t3, claude, gemini, codex] = await Promise.all([
    which("t3"), which("claude"), which("gemini"), which("codex"),
  ]);
  const health = backend ? await backend.healthCheck() : { connected: false, reason: "Not checked." };
  const helpers = [
    { id: "claude", name: "Claude", found: Boolean(claude), path: claude, signIn: health.connected ? "verified through the connected backend" : "not verified" },
    { id: "gemini", name: "Gemini", found: Boolean(gemini), path: gemini, signIn: health.connected ? "verified through the connected backend" : "not verified" },
    { id: "codex", name: "Codex", found: Boolean(codex), path: codex, signIn: health.connected ? "verified through the connected backend" : "not verified" },
  ];
  return {
    t3Code: { found: Boolean(t3), path: t3, connected: health.connected, reason: health.connected ? "Connected and verified." : health.reason },
    helpers,
    mode: health.connected ? "live" : "simulated",
    setupComplete: health.connected && helpers.some((h) => h.found),
    nextSteps: [
      ...(!t3 ? ["Install T3 Code (the free app Maestro drives) — Maestro can guide this, but the install itself happens in T3 Code's own installer."] : []),
      ...helpers.filter((h) => !h.found).map((h) => `Install and sign in to ${h.name} — Maestro detected it is not on this machine yet.`),
      ...(health.connected ? [] : ["Connect Maestro to your T3 Code (set its address) so lanes can be verified before any run claims to be live."]),
    ],
  };
}
