// Demo backend: offline simulated helpers with distinct, structured
// viewpoints. Implements the same interface as every live backend, so the
// engine and UI cannot tell the difference except via the honest labels:
// healthCheck always reports connected:false (it is NOT a live connection)
// and every step result carries simulated:true.

import { BackendInterface } from "./BackendInterface.js";
import { simulatedLaneRun } from "../simulated.js";

export class SimulatedBackend extends BackendInterface {
  constructor() {
    super();
    this.name = "simulated";
    this.label = "Demo mode — simulated helpers";
  }
  async healthCheck() {
    return { connected: false, reason: "Demo mode: no live backend is connected. Results come from simulated helpers." };
  }
  async runStep({ provider, role, prompt, brief, step, model = null, effort = null }) {
    const out = simulatedLaneRun({ provider, role, prompt, brief, step });
    return { ...out, model, effort };
  }
}
