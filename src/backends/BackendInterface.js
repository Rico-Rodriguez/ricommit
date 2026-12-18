// ORCHESTRATION BACKEND INTERFACE
// ================================
// The recipe engine, round caps, results layer, and UI depend ONLY on this
// interface — never on a specific backend's wire protocol.
//
// A backend is anything that can run one lane step: take a helper/provider
// name and a prompt, and return that helper's answer. Backends own their own
// connection details; the engine owns recipes, caps, and assembly.
//
//   healthCheck() -> { connected: boolean, reason?: string, detail?: any }
//       Honest verification. `connected: true` only after a real check
//       against the live backend succeeds — never assumed.
//
//   runStep({ provider, role, prompt, brief, step }) ->
//       { provider, role, text, claims: [{topic, stance, detail}],
//         tokensUsed: number, simulated: boolean }
//       Runs ONE lane step and returns its result. `claims` may be empty
//       for backends that return free text only; the disagreement view
//       then simply has nothing structured to compare for that lane.
//
//   name: string        — machine id, e.g. "t3-mcp", "simulated"
//   label: string       — human label for the UI badge
//
// Implemented backends:
//   #1  T3McpBackend       — stock T3 Code via its Orchestrator MCP server
//   —   SimulatedBackend   — offline demo mode (clearly labeled)
//
// Planned backends (same interface, no engine/UI changes needed):
//   —   Direct CLI drivers (Claude Code / Codex / Gemini-Antigravity headless)
//   —   OpenCode server API
//   —   ACP-protocol agents
//   —   Other aggregators exposing a delegate-style surface

export class BackendInterface {
  constructor() {
    if (new.target === BackendInterface) throw new Error("BackendInterface is abstract — use a concrete backend.");
    this.name = "abstract";
    this.label = "Abstract backend";
  }
  async healthCheck() { throw new Error("healthCheck() not implemented"); }
  async runStep(_args) { throw new Error("runStep() not implemented"); }
}

export function assertBackend(backend) {
  if (!backend || typeof backend.healthCheck !== "function" || typeof backend.runStep !== "function") {
    throw new Error("Not an orchestration backend: it must implement healthCheck() and runStep().");
  }
  return backend;
}
