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

**New here? Read [EXAMPLES.md](EXAMPLES.md) first** — what to say to
your agent, and four worked examples in plain English. See
[AUDIT.md](AUDIT.md) for the day Ricommit red-teamed itself (three
attackers, one from a rival model family), what it fixed, and the
later case study that fixed how runs get approved.

See [DEMOS.md](DEMOS.md) for real runs of every workflow, the effort comparison, and a first blind benchmark.

See [ACCESS.md](ACCESS.md) for how an agent reaches your other AIs — the routes, what each one needs from you, and what it never needs (passwords, API keys). See [TROUBLESHOOTING.md](TROUBLESHOOTING.md) for every failure the first real runs hit, annotated with what to do instead.

## Run it

```bash
cd ricommit   # wherever you cloned it
npm start            # http://localhost:4173
npm test             # engine / quota / disagreement tests
```

No dependencies to install — Node 20+ built-ins only.

## The normal setup

Ricommit was born in an r/MuseAgent thread: a non-coder, tired of
being the copy-paste middleman between the AIs they already pay for.
So the normal setup is the one they have — **web chats and apps,
already signed in**. No installs, no API keys, no terminal. The user
tells their agent once which helper takes which duty; that choice is
saved as a standing staffing sheet (`staffing` in the CLI) and reused
on every later run. What the user approves each time is the plan for
that job — never the staffing ritual again. Helper programs (CLIs)
are a sturdier door when they happen to exist, never a requirement.
Every run ends with a one-page review record (`report`) the user can
read or share.

## Install as a skill (for agents)

Users do not install or operate Ricommit themselves. They tell their agent the sentence from ricommit.com; the agent does the rest.

Agents: load [`skill/SKILL.md`](skill/SKILL.md) as the Ricommit skill — it is the primary operating contract; [`AGENT_GUIDE.md`](AGENT_GUIDE.md) is the fuller reference behind it. Run jobs through the JSON command-line entry:

```bash
node bin/ricommit.mjs health
node bin/ricommit.mjs plan second-opinion --brief "Should I accept this quote?"
node bin/ricommit.mjs approve <planId> --consent "<what the user said>"
node bin/ricommit.mjs run second-opinion --brief "Should I accept this quote?" --approval <token>
```

The skill carries the workflow IDs, packet discipline, duty/effort vocabulary, and honesty rules. The CLI returns the lanes that actually ran, model classes, claims, agreements, disagreements, synthesis, usage, and the decision-log ID as JSON.

**How a run starts (not optional):** first the agent asks the user which AIs they have and how they may be used — no probing before that conversation. Then it verifies only the lanes the user named and reports their states in plain words. The user picks which helper takes which duty ("you pick" from the user is a valid, recorded choice; agent defaults are not). The agent builds a plan — job, round cap, each duty's helper, effort, the surface it runs on, the attachments, plus a usage estimate — shows it, and only after the user's explicit yes records the approval (`approve`, with the user's own words) and runs with the single-use token it issues. Every run, no exceptions, no standing approvals. Each lane's surface and attachments are part of the plan and hashed into its manifest: substituting anything after approval voids the approval, and lanes on surfaces the CLI cannot drive run through the recorded `record-lane`/`collect` path, never off the record.

The site, [ricommit.com](https://ricommit.com), is prompt-first: the front door is the one sentence a user copies to their agent, and this repo is linked only as a footer reference for agents and the curious. The domain is registered at Northwest (it stays there); the page is served by GitHub Pages from `docs/` on master.

## What's in the box

- **Recipe engine** (`src/recipes.js`, `src/engine.js`) — five workflows as data:
  Second Opinion · Draft → Critique → Revise · Research → Second Opinion →
  Synthesis · Red Team My Plan · Meeting Prep. Each defines its lanes, a
  **hard round cap** (a run that asks for more rounds stops before starting,
  with zero usage consumed — tested), and per-step usage estimates.
- **Quota preview** (`src/quota.js`) — before any run, the UI shows per-step,
  per-round, and absolute-maximum usage. Nothing runs blind.
- **Skill packaging** (`skill/SKILL.md`, `bin/ricommit.mjs`) — the
  agent-facing install: a skill manifest plus a thin JSON CLI
  (`health` / `verify` / `plan` / `approve` / `run` / `record-lane` /
  `collect` / `receipt` / `crossed`) over the engine. `plan` produces the pre-flight plan
  (`src/plan.js`) — duties, helpers, efforts, surfaces, attachments,
  estimate — and `run` refuses to execute without the single-use
  approval token `approve` issued for that exact plan. Every run,
  whatever its outcome, lands in the decision log with its plan,
  consent, and executed lanes attached.
- **Results layer** — synthesis view, a **disagreement view** that surfaces
  only topics where lanes actually stated conflicting positions (computed
  from structured claims in `src/disagreement.js`), and a **persistent
  decision log** (`data/decisions.json`: date, brief, who recommended what,
  final call, outcome).
- **Decision receipts** (`src/receiptEnvelope.js`, `receipt` command) —
  any logged decision renders as a portable receipt: Markdown, a
  self-contained HTML page, and a JSON twin embedded in the HTML. The
  receipt carries a content hash, a chosen share level (full, summary
  by default, or minimal), and an optional link to the decision it
  continues. `receipt --verify` checks a receipt against its own
  payload and, when the decision is in the local log, against the
  stored entry.
- **What-crossed view** (`src/crossed.js`, `crossed` command) — for any
  decision, the itemized list of what each helper was sent (the brief,
  the exact attachment slices, chained step outputs) and what never
  left the machine: unsent attachment remainders, the approval words,
  the log itself, and helpers' raw answers to each other.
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
  spawning, real sign-in checks. Where no helper is verified, lanes
  honestly report not-connected/unverified and refuse rather than
  fabricating output. On the owner's PC, the first Door-1 attempts
  (Dec 18, 2026) verified Codex as signed in through Ricommit's own
  health check — and surfaced real transport bugs, recorded with the
  current state in [AUDIT.md](AUDIT.md). No end-to-end live run has
  completed yet. Model/effort resolution lives in `src/models.js`
  (capability classes, never pinned versions).
- **Demo:** `src/backends/SimulatedBackend.js` — same interface, honestly labeled.
- **Planned, no redesign needed:** direct CLI drivers (Claude Code / Codex /
  Gemini-Antigravity headless), OpenCode's server API, ACP-protocol agents,
  other aggregators. Adding one = writing one adapter file.

A test proves the point: the engine runs unchanged against a fake backend
that shares no code with any real helper.

## Live vs simulated

Out of the box, Ricommit runs in **clearly labeled demo mode**:
simulated helpers with genuinely different points of view, so the
full flow — brief → usage preview → lanes → synthesis → disagreements
→ decision log — works end to end. The UI badge says "Demo mode" and
the setup view says exactly what is and isn't found. Nothing ever
claims a lane is connected when it hasn't been verified, and no
end-to-end live run has completed yet — AUDIT.md tracks the Door-1
attempts and what is blocking each lane, in the open.

## Layout

```
server.js            HTTP server + API (zero dependencies)
skill/SKILL.md       the skill manifest — primary operating contract
bin/ricommit.mjs     JSON CLI for host agents (health / plan / run)
src/recipes.js       the five workflows, as data
src/engine.js        run translation + hard round-cap enforcement
src/plan.js          pre-flight plan builder (surfaces bound into plan id)
src/quota.js         pre-run usage estimates
src/disagreement.js  conflict detection across lanes
src/simulated.js     demo-mode helpers (distinct, structured viewpoints)
src/backends/        backend interface + adapters (direct CLI, simulated demo)
src/decisionLog.js   persistent decision log
src/setup.js         setup detection (honest states)
public/index.html    the whole front end
docs/                the ricommit.com page (GitHub Pages, prompt-first)
tests/               node:test suite (31 tests)
```
