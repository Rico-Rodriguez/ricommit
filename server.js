// Ricommit server — zero dependencies, Node built-ins only.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { RECIPES, getRecipe } from "./src/recipes.js";
import { modelFor, classLabel } from "./src/models.js";
import { estimateRun } from "./src/quota.js";
import { runRecipe } from "./src/engine.js";
import { DecisionLog } from "./src/decisionLog.js";
import { selectBackend, backendReport } from "./src/backends/index.js";
import { detectSetup } from "./src/setup.js";

const root = dirname(fileURLToPath(import.meta.url));
// Per-boot session token (audit fix): origin/host checks are not
// authentication. The token is generated at startup and injected ONLY
// into the page this server serves; mutations must present it. A
// cross-origin page cannot read our page, so it cannot learn the token.
const { randomBytes } = await import("node:crypto");
const SESSION_TOKEN = randomBytes(24).toString("hex");
const log = new DecisionLog(join(root, "data", "decisions.json"));
const PORT = process.env.PORT || 4173;

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}
async function bodyJson(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

let activeRuns = 0;
const server = createServer(async (req, res) => {
  // Local control-plane guard (self-audit fix): mutations are accepted
  // only from this machine's own pages/clients. A hostile website's
  // cross-origin POST to localhost, or a DNS-rebound host, is refused —
  // runs spend the user's subscription quota, so the port is not public.
  if (req.method !== "GET") {
    const host = String(req.headers.host || "");
    const origin = req.headers.origin;
    const hostOk = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
    const originOk = !origin || new URL(origin).host === host;
    const tokenOk = req.headers["x-ricommit-token"] === SESSION_TOKEN;
    if (!hostOk || !originOk || !tokenOk) return json(res, 403, { error: "Refused: local requests with a valid session token only." });
  }
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname === "/api/recipes") {
      const enriched = RECIPES.map((r) => ({ ...r, steps: r.steps.map((st) => ({ ...st, effort: st.effort || "balanced", model: classLabel(st.provider, st.effort || "balanced") })) }));
      return json(res, 200, { recipes: enriched });
    }
    if (url.pathname === "/api/health") {
      const { live, health } = await selectBackend();
      return json(res, 200, { ok: true, mode: live ? "live" : "simulated", backend: health });
    }
    if (url.pathname === "/api/setup") { const { backend } = await selectBackend(); const d = await detectSetup(backend); d.backends = await backendReport(); return json(res, 200, d); }
    if (url.pathname === "/api/estimate" && req.method === "POST") {
      const { recipeId, brief } = await bodyJson(req);
      const recipe = getRecipe(recipeId);
      if (!recipe) return json(res, 404, { error: "Unknown workflow" });
      return json(res, 200, estimateRun(recipe, brief || ""));
    }
    if (url.pathname === "/api/run" && req.method === "POST") {
      if (activeRuns >= 2) return json(res, 429, { error: "Two runs are already in progress. Wait for one to finish." });
      activeRuns++;
      // Everything after the increment lives inside the try/finally
      // (Astra audit fix, Dec 21, 2026): a malformed body or a backend
      // selection failure used to leak the slot, and after two such
      // failures the server claimed two runs were in progress forever.
      try {
      const { recipeId, brief, rounds, assignments, attachments } = await bodyJson(req);
      const { backend, live } = await selectBackend();
      const result = await runRecipe({
        recipeId, brief, backend, assignments: assignments || null, attachments: attachments || [],
        requestedRounds: Math.max(1, Math.min(5, Number(rounds) || 1)),
      });
      result.live = live;
      if (result.status === "completed") {
        const entry = await log.add({
          brief,
          recipeName: result.recipeName,
          recommendations: result.laneClaims.map((l) => ({
            provider: l.provider, role: l.role,
            summary: (l.claims || []).map((c) => `${c.topic}: ${c.stance}`).join("; ") || l.text.slice(0, 160),
          })),
          synthesis: result.synthesis,
          disagreements: result.disagreements,
        });
        result.decisionId = entry.id;
      }
      return json(res, 200, result);
      } finally { activeRuns--; }
    }
    if (url.pathname === "/api/decisions" && req.method === "GET") return json(res, 200, { entries: await log.list() });
    if (url.pathname === "/api/decisions" && req.method === "POST") {
      const { id, finalCall, outcome } = await bodyJson(req);
      const updated = await log.update(id, { finalCall, outcome });
      if (!updated) return json(res, 404, { error: "Entry not found" });
      return json(res, 200, updated);
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      let html = await readFile(join(root, "public", "index.html"), "utf8");
      html = html.replace("</head>", `<script>window.__RICOMMIT_TOKEN__ = "${SESSION_TOKEN}";</script></head>`);
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(html);
    }
    return json(res, 404, { error: "Not found" });
  } catch (err) {
    return json(res, 500, { error: err.message });
  }
});

// Loopback only (Astra audit fix, Dec 21, 2026): the decision history
// and setup state this server exposes are the owner's, and the token
// guard covers writes only — binding every interface put read access
// on the whole local network.
server.listen(PORT, "127.0.0.1", () => console.log(`Ricommit running at http://localhost:${PORT}`));
