// Compatibility shim: the T3 Code client now lives in the backends folder
// as Backend #1 (T3McpBackend), behind the orchestration backend interface.
// New code should import from "./backends/index.js".
export { T3McpBackend as T3McpClient } from "./backends/T3McpBackend.js";
