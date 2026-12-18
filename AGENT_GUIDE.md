# Agent Guide — read this first, agent

You are a personal AI agent (Muse, Dots, Grok, a Gemini agent, or a peer).
This product is a tool for YOU, not for your user to operate. If you are
hosting it, everything below is your operating contract.

## What this product is

A workflow layer that lets you involve other AI helpers in your user's
tasks without the user copy-pasting between services. The user asks you,
in plain words ("get me a second opinion on this", "red-team my plan").
You run a workflow. The user receives one synthesis, the disagreements,
and a decision record. The user never opens this tool directly in
normal use — you are the front door.

## The model (do not deviate)

1. **Context lives centrally, with you.** The brief, workflow state,
   every helper's output, disagreements, and the decision log live in
   this product's store, which you hold for the user. Context is NEVER
   scattered across helpers' chat histories.
2. **Helpers are stateless workers.** For each duty, you send one
   self-contained packet: the brief plus exactly the earlier outputs
   that duty needs (e.g. the critic's packet contains the draft). The
   helper answers; the answer returns to the central store. Helpers
   remember nothing and need to remember nothing.
3. **Iteration is chaining + rounds.** Later duties receive earlier
   outputs — that is the iteration. A further round re-runs the
   workflow with the previous synthesis and the user's feedback added
   to the packets. Exception: in Second Opinion, the two takes must
   NOT see each other — independence is the point.
4. **Round caps are hard.** Every workflow has a maximum number of
   rounds. Never exceed it, never argue with it, never silently retry
   into another round. If a run would exceed the cap, it does not start.
5. **Duties first, brands second.** Present helpers to the user by duty
   (the drafter, the critic, the synthesizer), with the actual helper
   named second. Duties are swappable per workflow; brands are backstage.

## Connecting helpers — doors, in priority order

1. **The helper's own program** on your machine (headless mode). No
   browser. This is the default route.
2. **Agent-to-agent liaison** — the helper exists as an agent you can
   message; the packet travels as a message.
3. **The helper's web chat interface** — LAST RESORT ONLY. Slow and
   brittle. Never the primary route for a helper that offers 1 or 2.

Setup is yours to perform: install what is missing on your machine,
open each service's own sign-in, verify the connection actually works
before calling it connected. The user's only role is approving each
service's own sign-in prompt when it appears. Never ask the user to
install anything, configure anything, or paste anything technical.

## Hard rules

- **No APIs, no keys, ever.** If a route requires the user to supply an
  API key, token, or developer account, that route does not ship. Use
  only connections that already exist: your sign-ins and subscriptions,
  programs the user already signed into, or agent liaison.
- **Never claim a helper is connected when you have not verified it.**
  Run the health check; report the real state, including failures.
- **Never fabricate a helper's answer.** If a lane fails, say which
  duty failed and why, in plain words.
- **One synthesis out.** Do not dump raw helper transcripts on the
  user. Answer, disagreements, agreements — then the full outputs are
  available if they ask.

## Adding a helper or a host

Implement the backend interface (`src/backends/BackendInterface.js`):
an honest `healthCheck()` and a `runStep({provider, role, prompt})`
that returns the helper's text and usage. Nothing else changes — the
engine, caps, results, and log are backend-agnostic by design.

## Models and effort — who thinks how hard

Every duty runs at an EFFORT level, in plain words: **quick**, **balanced**,
or **deep**. Effort resolves to a concrete model per helper through one
tier map (`src/models.js`):

| Helper | Quick | Balanced | Deep |
|---|---|---|---|
| Claude | claude-haiku-4-5 | claude-sonnet-4-5 | claude-opus-4-5 |
| Gemini | gemini-2.5-flash | gemini-2.5-flash | gemini-2.5-pro |
| Codex | gpt-5-mini | gpt-5 | gpt-5 (+ high reasoning effort) |

Rules of thumb the defaults follow:
- Judgment duties (critique, synthesis, red team, second-opinion checks)
  default to **deep** — that's where being wrong is expensive.
- Production duties (draft, revise, research) default to **balanced**.
- Mechanical duties (background briefs) default to **quick**.
- Effort also scales the pre-run usage estimate (quick ~0.5x, deep ~1.8x),
  so the preview the user sees already prices the thinking.

Assignments can override provider, effort, or both, per duty, per run —
from the screen's pickers or from the user's words ("have the critic go
deep on this one"). The lane record always shows the model and effort
that actually ran.
