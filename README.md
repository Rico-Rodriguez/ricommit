# Ricommit

One brief in. Your helpers work it together. One clear answer out.

Ricommit is a tool FOR personal AI agents — Muse, Dots, Grok, Gemini
agents, and their peers. It is not another app for users to learn.

The user just talks to the agent they already have ("get me a second
opinion on this", "red-team my plan"). Ricommit is the machinery their
agent uses to do that properly: proven workflows, swappable duties
(one helper drafts, another critiques, a third synthesizes), hard round
caps so agents never loop each other forever, a disagreement view, and
a decision log. One brief in, helpers talk to *each other* instead of
the user copy-pasting between them, one clear answer out.

**No APIs. No keys. Ever.** Typical users will never see an API key, a
token, or a developer console. Helpers are reached only through
connections that already exist: the agent's own sign-ins and
subscriptions, helper programs the user already signed into, or
agent-to-agent liaison (one agent asking another). If a route would
require the user to paste an API key, that route does not ship.

Ricommit is universal by design — it knows nothing about any specific
agent or helper product; hosts and helpers both connect through
pluggable adapters (see Architecture below).

**New here? Read [EXAMPLES.md](EXAMPLES.md) first** — and see [AUDIT.md](AUDIT.md) for the day Ricommit red-teamed itself (three attackers, one from a rival model family) and what it fixed. — what to say to your agent, and four worked examples in plain English.

See [DEMOS.md](DEMOS.md) for real runs of every workflow, the effort comparison, and a first blind benchmark.

## Run it

```bash
cd ricommit   # wherever you cloned it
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
- **Setup wizard logic** (`src/setup.js`) — honestly detects the
  Claude / Gemini / Codex programs on the machine and only marks a sign-in
  "verified" after a real backend health check passes.

## Who hosts Ricommit, who helps

- **Hosts** are personal agents — Muse first, but equally Dots, Grok,
  a Gemini agent, or any agent that can follow a workflow and talk to
  other helpers. The host is the front door; the user never opens
  Ricommit directly in normal use. (The web screen in `public/` is a
  demo window into the machinery, not the product's front door.)
- **Helpers** are whoever does the duties inside a workflow. In the UI
  they are named by duty first — the drafter, the critic, the
  synthesizer — with the actual helper shown second. Duties are
  swappable per workflow.

## Architecture: one engine, many backends

The recipe engine, caps, results layer, and UI depend only on an
**orchestration backend interface** (`src/backends/BackendInterface.js`):
`healthCheck()` + `runStep({provider, role, prompt})`. All backend-specific
knowledge is isolated in one adapter module per backend:

- **Live routing (implemented):** `src/backends/RoutingBackend.js`
  multiplexes one `src/backends/CliBackend.js` per provider — direct
  headless CLI drivers (`codex exec`, `claude -p`, `gemini -p`) — so each
  duty in a mixed-provider workflow runs on its own helper. Real
  spawning, real sign-in checks. In this sandbox the Codex program is
  installed but **not signed in**, so lanes honestly report
  not-connected/unverified and refuse rather than fabricating output;
  sign in once on the machine and it goes live with no code changes.
  Model/effort resolution lives in `src/models.js` (capability classes,
  never pinned versions).
- **Demo:** `src/backends/SimulatedBackend.js` — same interface, honestly labeled.
- **Planned, no redesign needed:** direct CLI drivers (Claude Code / Codex /
  Gemini-Antigravity headless), OpenCode's server API, ACP-protocol agents,
  other aggregators. Adding one = writing one adapter file.

A test proves the point: the engine runs unchanged against a fake backend
that shares no code with any real helper.

## Live vs simulated

In this sandbox no helper is signed in, so Ricommit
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
src/backends/        backend interface + adapters (direct CLI, simulated demo)
src/decisionLog.js   persistent decision log
src/setup.js         setup detection (honest states)
public/index.html    the whole front end
tests/               node:test suite
```
