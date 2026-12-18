// Live path: talk to a stock T3 Code install through its Orchestrator MCP
// service (apps/server/src/mcp/OrchestratorMcpService.ts in t3code).
// Surface used: capabilities, createThreads, delegateTask, taskStatus,
// cancelTask, listThreads, readThread, sendToThread, waitForThread.
//
// Honesty rule: a lane is "connected" only after a real capabilities call
// succeeds. Any failure returns connected:false with the reason — the UI
// must never show a lane as connected on anything less.

export class T3McpClient {
  constructor(url = process.env.MAESTRO_T3_MCP_URL || "") {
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

  /** Verify the live connection. Returns {connected, reason?, capabilities?} */
  async healthCheck() {
    if (!this.configured) {
      return { connected: false, reason: "No T3 Code address is set (MAESTRO_T3_MCP_URL). Maestro is running in demo mode." };
    }
    try {
      const capabilities = await this._rpc("tools/call", { name: "capabilities", arguments: {} });
      return { connected: true, capabilities };
    } catch (err) {
      return { connected: false, reason: `T3 Code did not answer at the saved address: ${err.message}` };
    }
  }

  /** One lane step over live T3: delegate a task to a provider and wait for its result. */
  async delegateTask({ provider, prompt, timeoutMs = 240000 }) {
    const result = await this._rpc("tools/call", {
      name: "delegate_task",
      arguments: { target: { provider }, prompt },
    }, timeoutMs);
    const text =
      result?.content?.map((c) => c.text || "").join("\n").trim() ||
      result?.text ||
      "";
    return { provider, text, claims: [], tokensUsed: result?.usage?.totalTokens || 0, simulated: false };
  }
}
