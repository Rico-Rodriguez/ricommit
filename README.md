# Maestro

One brief in. Your helpers work it together. One clear answer out.

Maestro is a non-coder-friendly multi-model orchestration product that sits
**on top of a stock, unmodified T3 Code install** and drives it through T3
Code's own Orchestrator MCP server (`apps/server/src/mcp/OrchestratorMcpService.ts`:
capabilities, createThreads, delegateTask, taskStatus, cancelTask, listThreads,
readThread, sendToThread, waitForThread). Maestro does not fork T3 Code.

## Run it

```bash
cd ~/workspace/maestro
npm start            # http://localhost:4173
npm test             # engine / quota / disagreement tests
```

No dependencies to install — Node 20+ built-ins only.

## What's in the box

- **Recipe engine** (`src/recipes.js`, `src/engine.js`) — five workflows as data:
  Second Opinion · Draft → Critique → Revise · Research → Second Opinion →
  Synthesis · Red Team My Plan · Meeting Prep. Each defines its lanes, a
  **hard round cap** (a run that asks for more rounds stops before starting,
  with zero usage consumed — tested), and per-step usage estimates.
- **Quota preview** (`src/quota.js`) — before any run, the UI shows per-step,
  per-round, and absolute-maximum usage. Nothing runs blind.
- **Results layer** — synthesis view, a **disagreement view** that surfaces
  only topics where lanes actually stated conflicting positions (computed
  from structured claims in `src/disagreement.js`), and a **persistent
  decision log** (`data/decisions.json`: date, brief, who recommended what,
  final call, outcome).
- **Front end** (`public/index.html`) — workflow cards, brief box, usage
  preview, run view with per-lane status, disagreement/agreement views,
  decision log, usage panel, setup view. No coding vocabulary anywhere.
- **Setup wizard logic** (`src/setup.js`) — honestly detects T3 Code and the
  Claude / Gemini / Codex programs on the machine and only marks a sign-in
  "verified" after a real T3 Code connection check passes.
- **Live MCP path** (`src/mcpClient.js`) — set `MAESTRO_T3_MCP_URL` to a
  running T3 Code Orchestrator MCP address and Maestro verifies it with a
  real capabilities call, then runs lanes live via `delegate_task`.

## Architecture: one engine, many backends

The recipe engine, caps, results layer, and UI depend only on an
**orchestration backend interface** (`src/backends/BackendInterface.js`):
`healthCheck()` + `runStep({provider, role, prompt})`. All backend-specific
knowledge is isolated in one adapter module per backend:

- **Backend #1 (implemented):** `src/backends/T3McpBackend.js` — stock T3 Code
  via its Orchestrator MCP server.
- **Backend #2 (implemented):** `src/backends/CliBackend.js` — direct headless
  CLI driver (`codex exec`, `claude -p`, `gemini -p`). Real spawning, real
  sign-in checks. In this sandbox the Codex program is installed but **not
  signed in**, so this backend honestly reports not-connected and refuses to
  run lanes rather than fabricating output; sign in once on the machine and
  it goes live with no code changes.
- **Demo:** `src/backends/SimulatedBackend.js` — same interface, honestly labeled.
- **Planned, no redesign needed:** direct CLI drivers (Claude Code / Codex /
  Gemini-Antigravity headless), OpenCode's server API, ACP-protocol agents,
  other aggregators. Adding one = writing one adapter file.

A test proves the point: the engine runs unchanged against a fake backend
that shares no code with T3.

## Live vs simulated

In this sandbox no T3 Code install / MCP address is available, so Maestro
runs in **clearly labeled demo mode**: simulated helpers with genuinely
different points of view, so the full flow — brief → usage preview → lanes →
synthesis → disagreements → decision log — works end to end. The UI badge
says "Demo mode" and the setup view says exactly what is and isn't found.
Nothing ever claims a lane is connected when it hasn't been verified.

## Layout

```
server.js            HTTP server + API (zero dependencies)
src/recipes.js       the five workflows, as data
src/engine.js        run translation + hard round-cap enforcement
src/quota.js         pre-run usage estimates
src/disagreement.js  conflict detection across lanes
src/simulated.js     demo-mode helpers (distinct, structured viewpoints)
src/backends/        backend interface + adapters (T3 MCP #1, direct CLI #2, simulated demo)
src/decisionLog.js   persistent decision log
src/setup.js         setup detection (honest states)
public/index.html    the whole front end
tests/               node:test suite
```
