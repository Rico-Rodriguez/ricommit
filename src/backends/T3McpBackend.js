// Backend #1: stock T3 Code, driven through its Orchestrator MCP server
// (apps/server/src/mcp/OrchestratorMcpService.ts in the t3code repo).
// Surface used: capabilities, createThreads, delegateTask, taskStatus,
// cancelTask, listThreads, readThread, sendToThread, waitForThread.
//
// ALL T3-specific knowledge lives in this file. Nothing outside the
// backends/ folder should import T3 concepts.

import { BackendInterface } from "./BackendInterface.js";

export class T3McpBackend extends BackendInterface {
  constructor(url = process.env.MAESTRO_T3_MCP_URL || "") {
    super();
    this.name = "t3-mcp";
    this.label = "T3 Code (live)";
    this.url = url;
    this._id = 0;
  }

  get configured() {
    return Boolean(this.url);
  }

  async _rpc(method, params = {}, timeoutMs = 8000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(this.url, {
        method: "POST",
        signal: ctrl.signal,
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++this._id, method, params }),
      });
      if (!res.ok) throw new Error(`T3 MCP answered HTTP ${res.status}`);
      const body = await res.json();
      if (body.error) throw new Error(body.error.message || "T3 MCP returned an error");
      return body.result;
    } finally {
      clearTimeout(t);
    }
  }

  async healthCheck() {
    if (!this.configured) {
      return { connected: false, reason: "No T3 Code address is set (MAESTRO_T3_MCP_URL). Maestro is running in demo mode." };
    }
    try {
      const capabilities = await this._rpc("tools/call", { name: "capabilities", arguments: {} });
      return { connected: true, detail: capabilities };
    } catch (err) {
      return { connected: false, reason: `T3 Code did not answer at the saved address: ${err.message}` };
    }
  }

  async runStep({ provider, role, prompt, timeoutMs = 240000 }) {
    const result = await this._rpc("tools/call", {
      name: "delegate_task",
      arguments: { target: { provider }, prompt },
    }, timeoutMs);
    const text =
      result?.content?.map((c) => c.text || "").join("\n").trim() ||
      result?.text ||
      "";
    return { provider, role, text, claims: [], tokensUsed: result?.usage?.totalTokens || 0, simulated: false };
  }
}
