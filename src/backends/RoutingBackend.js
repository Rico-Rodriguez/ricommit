// RoutingBackend — multiplexes per-provider backends behind the one
// backend interface. Round-2 audit fix: a single CliBackend drives ONE
// provider, but recipes mix providers per step; without routing, a live
// run with one signed-in helper died on the first cross-provider step.
// The router dispatches each step to its own provider's backend and
// fails honestly when a step's provider has no usable backend.

import { BackendInterface } from "./BackendInterface.js";

export class RoutingBackend extends BackendInterface {
  /** @param {Object<string, BackendInterface>} byProvider */
  constructor(byProvider) {
    super();
    this.name = "routing";
    this.label = "Live helpers (routed per duty)";
    this.byProvider = byProvider;
  }

  async healthCheck() {
    // Round-3 fix: `connected` means at least one VERIFIED sign-in.
    // Installed-but-unverified lanes make the router `usable`, never
    // "connected" — the aggregate no longer contradicts its own detail.
    const detail = {};
    let anyVerified = false;
    let anyUsable = false;
    for (const [provider, backend] of Object.entries(this.byProvider)) {
      const h = await backend.healthCheck();
      detail[provider] = h;
      if (h.connected) anyVerified = true;
      if (h.connected || h.unverified) anyUsable = true;
    }
    return { connected: anyVerified, usable: anyUsable, detail, ...(anyUsable ? {} : { reason: "No helper is signed in or installed." }) };
  }

  /** Providers with a backend that is verified-connected or installed-unverified. */
  async usableProviders() {
    const out = [];
    for (const [provider, backend] of Object.entries(this.byProvider)) {
      const h = await backend.healthCheck();
      if (h.connected || h.unverified) out.push(provider);
    }
    return out;
  }

  async runStep(args) {
    const backend = this.byProvider[args.provider];
    if (!backend) throw new Error(`No live backend for ${args.provider}. Sign that helper in, or reassign the duty to a connected helper.`);
    return backend.runStep(args);
  }
}
