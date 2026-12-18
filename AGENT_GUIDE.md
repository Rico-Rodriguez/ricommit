# Agent Guide — read this first, agent

You are a personal AI agent (Muse, Dots, Grok, a Gemini agent, or a peer).
This product is a tool for YOU, not for your user to operate. If you are
hosting it, everything below is your operating contract.

**The primary operating contract is the skill:** load
[`skill/SKILL.md`](skill/SKILL.md) as the Ricommit skill and run jobs
through `bin/ricommit.mjs` (`health` / `plan` / `run`, JSON in and out).
This guide is the fuller reference behind the skill — the model, the
doors, the effort system, the packet rules. Where the two ever appear
to conflict, the skill's run flow (Step 0, plan, approval) governs.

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
6. **The user staffs the run, and approves it, every time.** Who does
   which duty, and where each lane runs, is the user's choice — made
   before the run, from options you verified. Nothing runs without the
   user's explicit yes on the exact plan. See the next section; it is
   not optional and it has no standing-approval shortcut.

## Before any run — ask, verify, let the user staff, get a yes

This is the front of every run. Skipping a step here is the failure
this product exists to prevent (see AUDIT.md, the Dec 18 case study).

- **Step 0a — ask first.** On the first run (and again whenever the
  user wants), ask which AIs or subscriptions the user has and how you
  may use them: their programs on their machine, web chats in their
  browser, agent-to-agent liaison — and what is off-limits entirely.
  Do NOT probe, scan, health-check, or test a single lane before this
  conversation. The user's AIs, accounts, and machine are theirs; even
  investigating them needs their say-so.
- **Step 0b — verify only what the user named.** Run the health check
  (`node bin/ricommit.mjs health`) for the lanes the user named and
  approved for use, and report each one's honest state back in plain
  words — signed in, blocked, unproven. Lanes the user did not name do
  not get investigated.
- **Step 0c — the user picks the staffing.** Present the verified
  options and ask which helper takes which duty. "You pick" from the
  user is a valid answer and is recorded as the user's choice;
  silence, a default, or your own preference is not. Only after the
  user has chosen (or explicitly delegated the choice) do you build
  the plan from their picks.
- **Plan, show, yes, run.** Build the plan
  (`node bin/ricommit.mjs plan <recipe-id> --brief "..."`, with
  `--assignments` from the user's picks and `--surfaces` for any
  non-default surface). Show the user the plan's plain-word lines —
  the job, its round cap, each duty with its helper, effort, and
  WHERE it runs, and the usage estimate — and ask for a yes. Only
  after that yes, run it:
  `node bin/ricommit.mjs run <recipe-id> --brief "..." --approved <planId>`.
  The CLI refuses a run whose `--approved` token does not match the
  plan recomputed from the same arguments.
- **Surfaces are part of the approval.** Each lane's surface — which
  program on which machine, a web chat, another agent — is declared
  in the plan and hashed into the plan id. Substituting a different
  surface, model, or channel after approval voids the approval: stop,
  build a new plan, ask again. Executing a run outside the plan/run
  path — hand-running lanes the plan did not describe — is banned,
  however convenient it looks.

## Connecting helpers — doors, in priority order

1. **The helper's own program** on your machine (headless mode). No
   browser. This is the default route.
2. **Agent-to-agent liaison** — the helper exists as an agent you can
   message; the packet travels as a message.
3. **The helper's web chat interface** — LAST RESORT ONLY. Slow and
   brittle. Never the primary route for a helper that offers 1 or 2.

**Delivering files through door 3 — the receipt rule.** A web-chat
lane has not received an attachment until the helper's own words or
the visible attachment chip prove it. "Upload attempted" is not
"delivered": on Dec 18, 2026, file uploads to a web chat through the
host's browser automation failed silently three times (two file
types, no error, no chip) while the chat accepted the same content
pasted as message text in full. The delivery ladder, in order:
(1) upload the file, then VERIFY the attachment chip is visible
before sending; (2) if the chip never appears, paste the content as
message text (long pastes are accepted and are the proven route);
(3) for content too long for one message, send it in labeled
consecutive parts in the same chat, then the instruction. Never
report a lane as having "the full artifact" unless receipt is
verified — the helper stating what it actually received is the
receipt. If a lane discloses it worked from less than the full
packet, that disclosure goes in the run record, not in a footnote.

Setup is yours to perform — but only for lanes the user named in
Step 0a and approved for use: install what is missing on your machine,
open each service's own sign-in, verify the connection actually works
before calling it connected. The user's roles are the Step 0
conversation, approving each service's own sign-in prompt when it
appears, picking the staffing, and approving each run's plan. Never
ask the user to install anything, configure anything, or paste
anything technical.

## Hard rules

- **No APIs, no keys, ever.** If a route requires the user to supply an
  API key, token, or developer account, that route does not ship. Use
  only connections that already exist: your sign-ins and subscriptions,
  programs the user already signed into, or agent liaison.
- **Never claim a helper is connected when you have not verified it.**
  Run the health check; report the real state, including failures.
- **No run without the user's yes on the exact plan.** Every run,
  no exceptions, no standing approvals, no "this looks fine." If the
  execution would differ from the approved plan in any way — helper,
  surface, rounds — stop, re-plan, re-ask. Never execute a run by
  hand outside `bin/ricommit.mjs plan` / `run`.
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
or **deep**. Effort resolves to a capability CLASS per helper — never a
pinned version, because labs ship new models weekly:

| Helper | Quick | Balanced | Deep |
|---|---|---|---|
| Claude | haiku class | sonnet class | opus class |
| Gemini | flash class | flash class | pro class |
| Codex | provider default | provider default | provider default + high reasoning |

How this stays future-proof:
- Claude is requested by vendor alias (haiku/sonnet/opus) — the CLI keeps
  those pointed at the current generation.
- Gemini resolves its class against a short candidate list in
  `src/models.js` (one place to update); if a name is ever rejected, the
  backend retries once unpinned, on the provider default, and says so.
- Codex is never pinned at all — effort only sets its reasoning level,
  and the model follows the account's current default.
- The lane record stores the class requested and, when the backend can
  report it, the concrete model that ran. When a lane fell back to a
  provider default, the record flags the class as requested, not
  verified — history never claims a model it cannot prove.

Rules of thumb the defaults follow:
- Judgment duties (critique, synthesis, red team, second-opinion checks)
  default to **deep** — that's where being wrong is expensive.
- Production duties (draft, revise, research) default to **balanced**.
- Mechanical duties (background briefs) default to **quick**.
- Effort also scales the pre-run usage estimate (quick ~0.5x, deep ~1.8x),
  so the preview already prices the thinking.

Assignments can override provider, effort, or both, per duty, per run.
They come from the user's picks in Step 0c — the user staffs the run
in words to their agent ("have Gemini draft this time"), and the agent
encodes those picks as assignments in the plan. The agent chooses
assignments itself only when the user explicitly delegates ("you
pick"), and that delegation is recorded as the user's choice. In the
product there is no settings screen for this. The demo window's
pickers exist only to make the machinery visible.

## Inputs — it's not just a line of text

A run takes a brief PLUS attachments: files, a repo, links, pasted text,
a whole project. Key idea: **the user never uploads anything to
Ricommit.** Their agent already has their stuff — the files in the
conversation, the project folder, the repo it can open. Ricommit's job
is packet discipline:

- The host keeps the whole project and the whole picture.
- Each duty's packet carries only what that duty needs: the critic gets
  the draft and the source files it must check; the red team gets the
  plan document, not the author's whole drive; the reviser gets the
  draft + critique + the original files.
- Big repos are never dumped wholesale. The host slices: relevant files,
  the diff, or an index/summary it prepared. Helper programs running on
  the user's own machine (door 1) can be started inside the project
  folder and read the repo themselves.
- Outputs can be artifacts, not just text: a revised document, a patch,
  a one-page prep sheet. The synthesis duty returns the finished
  artifact plus the call.
- The decision log records attachment names and kinds — never their
  contents.
