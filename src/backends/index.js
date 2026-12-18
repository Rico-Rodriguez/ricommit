// Backend selection: build a RoutingBackend over every CLI provider;
// it is "live" when at least one provider is verified-connected or
// installed-unverified. Otherwise fall back to the labeled demo backend.

import { SimulatedBackend } from "./SimulatedBackend.js";
import { CliBackend } from "./CliBackend.js";
import { RoutingBackend } from "./RoutingBackend.js";

export { BackendInterface, assertBackend } from "./BackendInterface.js";
export { SimulatedBackend } from "./SimulatedBackend.js";
export { CliBackend, availableCliProviders } from "./CliBackend.js";
export { RoutingBackend } from "./RoutingBackend.js";

const PROVIDERS = ["codex", "claude", "gemini"];

export async function selectBackend() {
  const byProvider = {};
  for (const p of PROVIDERS) byProvider[p] = new CliBackend(p);
  const router = new RoutingBackend(byProvider);
  const health = await router.healthCheck();
  if (health.connected || health.usable) return { backend: router, health, live: true };
  const sim = new SimulatedBackend();
  return { backend: sim, health: await sim.healthCheck(), live: false };
}

/** Health of every backend Ricommit knows about, for the setup view. */
export async function backendReport() {
  const report = [];
  for (const p of PROVIDERS) {
    const cli = new CliBackend(p);
    report.push({ name: cli.name, label: cli.label, health: await cli.healthCheck() });
  }
  const sim = new SimulatedBackend();
  report.push({ name: sim.name, label: sim.label, health: await sim.healthCheck() });
  return report;
}
