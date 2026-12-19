// Backend selection: build a RoutingBackend over the requested CLI
// providers. Round-4 self-audit changes:
// - Selection and health are SCOPED to the providers asked for — the
//   old code probed all three CLIs on every health, plan, and run,
//   including lanes the user never named, contradicting Step 0b.
// - `live` now means at least one provider is VERIFIED signed in.
//   Installed-but-unverified providers are reported separately
//   (liveUnverified) instead of being collapsed into "live", which
//   used to let plans claim live mode with zero verified sign-ins.

import { SimulatedBackend } from "./SimulatedBackend.js";
import { CliBackend } from "./CliBackend.js";
import { RoutingBackend } from "./RoutingBackend.js";

export { BackendInterface, assertBackend } from "./BackendInterface.js";
export { SimulatedBackend } from "./SimulatedBackend.js";
export { CliBackend, availableCliProviders } from "./CliBackend.js";
export { RoutingBackend } from "./RoutingBackend.js";

const ALL_PROVIDERS = ["codex", "claude", "gemini"];

export function normalizeProviders(providers) {
  if (!providers || !providers.length) return [...ALL_PROVIDERS];
  const out = [...new Set(providers.map((p) => String(p).trim().toLowerCase()).filter(Boolean))];
  for (const p of out) {
    if (!ALL_PROVIDERS.includes(p)) throw new Error(`Unknown provider "${p}" — providers are: ${ALL_PROVIDERS.join(", ")}.`);
  }
  return out.length ? out : [...ALL_PROVIDERS];
}

export async function selectBackend(providers = null) {
  const scoped = normalizeProviders(providers);
  const byProvider = {};
  for (const p of scoped) byProvider[p] = new CliBackend(p);
  const router = new RoutingBackend(byProvider);
  const health = await router.healthCheck();
  if (health.connected) return { backend: router, health, live: true, liveUnverified: false, providers: scoped };
  if (health.usable) return { backend: router, health, live: false, liveUnverified: true, providers: scoped };
  const sim = new SimulatedBackend();
  return { backend: sim, health: await sim.healthCheck(), live: false, liveUnverified: false, providers: scoped };
}

/** Health of the requested backends, from ONE probe pass. */
export async function backendReport(providers = null) {
  const scoped = normalizeProviders(providers);
  const report = [];
  for (const p of scoped) {
    const cli = new CliBackend(p);
    report.push({ name: cli.name, label: cli.label, health: await cli.healthCheck() });
  }
  const sim = new SimulatedBackend();
  report.push({ name: sim.name, label: sim.label, health: await sim.healthCheck() });
  return report;
}
