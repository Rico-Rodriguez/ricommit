// Backend selection: try the live T3 Code backend first; only if its
// health check genuinely passes does Maestro run live. Otherwise fall
// back to the clearly labeled simulated backend.

import { T3McpBackend } from "./T3McpBackend.js";
import { SimulatedBackend } from "./SimulatedBackend.js";
import { CliBackend } from "./CliBackend.js";

export { BackendInterface, assertBackend } from "./BackendInterface.js";
export { T3McpBackend } from "./T3McpBackend.js";
export { SimulatedBackend } from "./SimulatedBackend.js";
export { CliBackend, availableCliProviders } from "./CliBackend.js";

export async function selectBackend() {
  const t3 = new T3McpBackend();
  const health = await t3.healthCheck();
  if (health.connected) return { backend: t3, health, live: true };
  return { backend: new SimulatedBackend(), health, live: false };
}

/** Health of every backend Maestro knows about, for the setup view. */
export async function backendReport() {
  const t3 = new T3McpBackend();
  const report = [{ name: t3.name, label: t3.label, health: await t3.healthCheck() }];
  for (const p of ["codex", "claude", "gemini"]) {
    const cli = new CliBackend(p);
    report.push({ name: cli.name, label: cli.label, health: await cli.healthCheck() });
  }
  const sim = new SimulatedBackend();
  report.push({ name: sim.name, label: sim.label, health: await sim.healthCheck() });
  return report;
}
