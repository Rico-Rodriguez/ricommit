// Backend selection: prefer a live backend whose health check genuinely
// passes; otherwise fall back to the clearly labeled simulated backend.

import { SimulatedBackend } from "./SimulatedBackend.js";
import { CliBackend } from "./CliBackend.js";

export { BackendInterface, assertBackend } from "./BackendInterface.js";
export { SimulatedBackend } from "./SimulatedBackend.js";
export { CliBackend, availableCliProviders } from "./CliBackend.js";

export async function selectBackend() {
  // Prefer a signed-in direct CLI backend; otherwise the labeled demo.
  for (const p of ["codex", "claude", "gemini"]) {
    const cli = new CliBackend(p);
    const health = await cli.healthCheck();
    if (health.connected) return { backend: cli, health, live: true };
  }
  const sim = new SimulatedBackend();
  return { backend: sim, health: await sim.healthCheck(), live: false };
}

/** Health of every backend Ricommit knows about, for the setup view. */
export async function backendReport() {
  const report = [];
  for (const p of ["codex", "claude", "gemini"]) {
    const cli = new CliBackend(p);
    report.push({ name: cli.name, label: cli.label, health: await cli.healthCheck() });
  }
  const sim = new SimulatedBackend();
  report.push({ name: sim.name, label: sim.label, health: await sim.healthCheck() });
  return report;
}
