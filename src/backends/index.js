// Backend selection: try the live T3 Code backend first; only if its
// health check genuinely passes does Maestro run live. Otherwise fall
// back to the clearly labeled simulated backend.

import { T3McpBackend } from "./T3McpBackend.js";
import { SimulatedBackend } from "./SimulatedBackend.js";

export { BackendInterface, assertBackend } from "./BackendInterface.js";
export { T3McpBackend } from "./T3McpBackend.js";
export { SimulatedBackend } from "./SimulatedBackend.js";

export async function selectBackend() {
  const t3 = new T3McpBackend();
  const health = await t3.healthCheck();
  if (health.connected) return { backend: t3, health, live: true };
  return { backend: new SimulatedBackend(), health, live: false };
}
