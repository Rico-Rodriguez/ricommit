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

- **Step 0a — ask first, and explain access before you ask.** On the
  first run (and again whenever the user wants), first explain — in
  plain words, from [ACCESS.md](ACCESS.md) — HOW you could reach each
  kind of helper (its own program, an MCP bridge, agent-to-agent, a
  shell route to their machine, driving the app window, remote desktop
  last), what each route needs from the user (a sign-in they do
  themselves, an approval in the service's own prompt), and what you
  never need (passwords, API keys). A user who does not know the routes
  cannot meaningfully choose between them. Then ask which AIs or
  subscriptions the user has and how you may use them: their programs
  on their machine, web chats in their browser, agent-to-agent
  liaison — and what is off-limits entirely.
  Do NOT probe, scan, health-check, or test a single lane before this
  conversation. The user's AIs, accounts, and machine are theirs; even
  investigating them needs their say-so.
- **Step 0b — verify only what the user named, and record it.** Check each named surface where it lives, then record every result with the CLI (`verify --surface "<the exact label the plan will declare>" --provider <codex|claude|gemini> --state connected|not-signed-in|unreachable|blocked`). This is enforced, not advised: **the plan command refuses any lane — declared surface or the helper's own program, primary or fallback — whose surface has no fresh (30-minute) "connected" record from that lane's provider** — an agent cannot staff from memory and verify later, because the plan will not exist. Freshness is judged on the LATEST record: a newer failure revokes an older "connected", and a future-dated record never counts. If a check comes back not-signed-in or unreachable, report it and let the user restaff; never quietly substitute. Run the health check
  (`node bin/ricommit.mjs health --providers <the named ones>`) for the lanes the user named and
  approved for use, and report each one's honest state back in plain
  words — signed in, blocked, unproven. Lanes the user did not name do
  not get investigated.
- **Step 0c — the user picks the staffing.** Present the verified
  options and ask which helper takes which duty. "You pick" from the
  user is a valid answer and is recorded as the user's choice;
  silence, a default, or your own preference is not. Only after the
  user has chosen (or explicitly delegated the choice) do you build
  the plan from their picks.
- **Plan, show, yes, approve, run.** Build the plan
  (`node bin/ricommit.mjs plan <recipe-id> --brief "..."`, with
  `--assignments` from the user's picks and `--surfaces` for any
  non-default surface). Show the user the plan's plain-word lines —
  the job, its round cap, each duty with its helper, effort, and
  WHERE it runs, the attachments, and the usage estimate — and ask
  for a yes. A valid yes is the user's own explicit words for this
  plan; silence, a timeout, or a prompt that never reached them is
  not a yes. Only after that yes, record the approval:
  `node bin/ricommit.mjs approve <planId> --consent "<what the user said>"`,
  which issues a single-use token that expires in 30 minutes. Then run:
  `node bin/ricommit.mjs run <recipe-id> --brief "..." --approval <token>`.
  The token is bound to the plan's full contents — brief, helpers,
  effort, rounds, surfaces, and attachments — recomputed at run time;
  anything different refuses. The plan id alone approves nothing, a
  used or expired token approves nothing, and a retry after a failure
  is a new plan and a new yes.
- **Surfaces are part of the approval.** Each lane's surface — which
  program on which machine, a web chat, another agent — is declared
  in the plan and hashed into the plan id. Substituting a different
  surface, model, or channel after approval voids the approval: stop,
  build a new plan, ask again. Lanes on surfaces the CLI cannot drive
  (web chats, app windows) run through the sanctioned record path —
  `record-lane` against the approved plan, then `collect` — never
  hand-run off the record and presented as a Ricommit run.

## Connecting helpers — doors

**Start from what the user already has.** Most people have their
helpers as web chats and apps they already pay for and stay signed
into. That is the normal setup, not a fallback: a web-chat lane on the
standing sheet is a first-class lane. Never make a user install a
program, a CLI, or anything else as the price of a first run.

When several routes to the SAME helper exist, prefer them in this
order — it ranks reliability, not worth:

1. **The helper's own program** on your machine (headless mode). No
   browser, nothing needs the user mid-run — the fastest, sturdiest
   door when it is already there.
2. **Agent-to-agent liaison** — the helper exists as an agent you can
   message; the packet travels as a message.
3. **The helper's web chat interface** — slower and more brittle
   (uploads fail silently, pages change), so it needs the receipt
   rule below and honest capture. For most users it is also the only
   door they have, and it works when driven carefully.

**Delivering files through door 3 — the receipt rule.** A web-chat
lane has not received an attachment until the helper's own words or
the visible attachment chip prove it. "Upload attempted" is not
"delivered." The delivery ladder, in order:
(1) **Computer-use window + the real file dialog — the verified
route.** Drive the helper's web chat in a window you control with
real mouse and keys, open its Upload menu, and pick the file in the
operating system's own file dialog. Verified end-to-end Dec 18,
2026: a text file and a PNG both attached to a web chat this way,
chips visible, the helper parsed the text file (128 lines). If the
controllable window is not signed in to the helper, sign it in
first — the email-code flow works: enter the account email, then
ask the user for the one thing only they can give you (the code
from their inbox) and type it in. One code, one time; the window
stays signed in after that.
(2) **Browser-automation upload — known broken, do not rely on it.**
On Dec 18, 2026, uploads driven through browser automation failed
silently every time: menu Upload, drag-and-drop, and direct
file-input assignment — two file types, no chip, no error, and the
file-picker dialog never appeared. The same automation also failed
to hand a granted file to its own worker at all. If this is the
only route you have, treat a missing chip as "not delivered,"
because it isn't.
(3) **Paste as message text — fallback for text only.** Long pastes
are accepted (a ~30 KB message arrived in full) and are proven, but
images and screenshots cannot be pasted, so paste is a fallback,
never the plan. For content too long for one message, send labeled
consecutive parts in the same chat, then the instruction.
Never report a lane as having "the full artifact" unless receipt is
verified — the helper stating what it actually received is the
receipt. If a lane discloses it worked from less than the full
packet, that disclosure goes in the run record, not in a footnote.

**Delivery receipts — enforced by the engine (Dec 19, 2026).** The
receipt rule above is no longer just discipline; the engine checks
it. Every lane in a plan carries a `receipt` — a check token bound
to that plan, plus the last line of the plan's declared evidence.
Every packet you write MUST carry the receipt instruction for its
lane (the exact wording is generated with the plan; it tells the
helper to open its answer with `RECEIPT <token> | <the last line of
the evidence, copied exactly>`). `record-lane` verifies the line
before a lane counts: a missing token or a wrong last line refuses
the lane, by name, and the answer is not recorded. Two things to
know cold:

- **A refused lane does not burn the approval.** Nothing was
  recorded, so the run has not started. Re-deliver the evidence,
  capture a fresh answer that opens with the receipt, and record
  again under the same approval.
- **Never write the receipt line into a captured answer yourself.**
  The line is proof the HELPER received the evidence; typing it in
  for them fabricates the proof and defeats the entire mechanism.
  If a helper cannot or will not produce it, that lane has failed —
  say so, and let the run stop loudly rather than quietly
  continuing with fewer answers.

Scope: the receipt covers the plan's DECLARED evidence (its
attachments, or the brief). Files you add mid-run — lane outputs
handed to a judge, say — are not in the plan, so they still ride on
the delivery-check paragraph: name each file's ending line in the
receiving lane's packet and make the helper confirm them before it
rules. And an echo proves arrival, not understanding — it is a
floor, not a guarantee.

## When a step fails — work the chain, ask at the right moments

A failed step is the start of the work, not the end of it. The
rules, in order:

1. **Climb before you conclude — inside the approved plan.** Climbing
   means working every door and delivery method THE APPROVED PLAN
   ALLOWS — the primary surface and its approved fallbacks — until
   you can name the blocker with evidence (what you tried, what the
   surface said). A route outside the plan is not climbing, it is
   substituting (rule 3), and it stops for the user. One failure is
   a data point, not a verdict. Dec 18, 2026 case study, the upload chain: browser
   automation uploads failed silently → the controllable window
   turned out to be signed out (a different problem wearing the
   first one's clothes) → signing it in needed a code only the
   user could provide → with the code entered, the real file
   dialog attached text AND image files on the first try. Four
   distinct problems, each hiding behind the previous one. The
   chain only looks like "uploads don't work" if you stop at the
   first link.
2. **Ask the user at decision points — early, with the exact ask.**
   When the next step needs something only the user can provide or
   decide — a sign-in code, a login only they can complete, a
   choice between routes with different trade-offs — ask once,
   name the single thing needed, and say what it unlocks. Asking
   is not failing; asking late, after hours of silent flailing, is.
3. **Never substitute silently.** Changing the delivery method,
   the surface, the scope, or where the user's files get stored
   (a cloud drive they didn't name, a different chat than the one
   approved) is a new decision, not a workaround. Stop, present
   the failure and the options, and let the user pick. Persistence
   applies to routes WITHIN the approved plan — never to the
   plan's terms.
4. **Never hand the work back.** "You could click it / restart it
   / check it yourself" is a product failure, every time. If a
   step genuinely cannot be done without the user, it shrinks to
   the smallest possible ask (one code, one tap) — stated plainly,
   with everything else already done.
5. **Report the chain, not just the outcome.** When something
   finally works after failing, the run record says what failed,
   in what order, and what fixed it — so the next agent starts
   from the map, not from zero.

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

**Starting from an answer the user already has (Dec 19, 2026).**
Often the user is not starting from zero — they are holding one
helper's finished answer and want it checked. That is a first-class
run, not a workaround: plan `draft-critique-revise` with
`--existing-draft <file>` and the user's text becomes the draft
lane. No helper writes the draft, no sign-in is verified for it,
and the plan says "supplied by you" in plain words. The approval
binds the draft by hash: `record-lane` accepts only that exact file
for the draft step, and the critique, revise, and polish lanes then
run on it as usual, receipts included. Use this whenever the user's
real words are "check this answer" — do not make a helper re-draft
what the user already has in hand.

## Field playbook — running lanes on real surfaces (learned Dec 18, 2026)

- If a helper app opens broken or crashed, relaunch it before concluding anything is blocked.
- Attach evidence through the OS real file dialog in a computer-use window; browser-automation uploads can fail with no error and no attachment. Always confirm the attachment is visibly attached before sending.
- To capture a helper's answer: the reliable route is asking the helper to write its answer verbatim to a file in a known folder, then fetching that file. Clipboard paste across sessions may be blocked; a lane counts as done only when its output is in a file you hold.
- An approved plan covers the whole run. Do not stop between lanes to ask again. Mid-run, ask the user only for what only they can give (a sign-in code, a biometric touch) — once, with everything else already in place.
- If one lane's evidence is weaker (pasted text instead of a real file), label that inside the packet you hand to the next lane, so the synthesis can weigh it.

## Transport rules — a run must not depend on babysitting (Dec 18, 2026, night)

Learned on the UI/UX pass, at the owner's direction:

1. **One user touch per run: the plan approval.** If a lane surface needs
   recurring human input mid-run (control approvals that expire between
   steps, prompts that may never reach the user), it is not a lane surface.
   Prefer, in order: the helper's own program (Door 1), an agent-to-agent
   route (Door 2), a file-drop route, and only then a driven window.
   A file-drop route means the packet travels as a file the helper's
   surface is known to open — staged in a folder that surface reads —
   and the answer is collected as a file the same way; it ranks above
   driving a window because nothing depends on a live screen session.
2. **Design capture into the packet.** Every lane instruction includes:
   "Also write your full answer, verbatim, to a file named <lane-file> in
   <known folder>." Collect outputs as files. Never plan to screen-scrape an
   answer or relay it through a clipboard.
3. **Preflight the whole path before showing a plan** — sign-in, attachment,
   generation, and capture, using the same mechanics the run will use. If
   capture cannot be proven, the surface stays out of the plan and the plan
   says why.
4. **Report at lane boundaries without being asked**: started, finished,
   captured, synthesis started, ruling ready. The user asking "Done?" means
   you already failed this rule.
5. **If a control request times out, say it did not get through.** Never tell
   the user to tap a card or check a screen unless you have evidence it
   reached them.

## Hardened transport — what the product now enforces (Dec 18, 2026)

These are mechanisms, not advice:

- **Capture files are automatic.** Every lane's packet ends with a
  CAPTURE instruction naming its file (`ricommit-out/<recipe>-<step>.md`),
  and the plan you show the user names each lane's file. Collect answers
  from those files. If a lane's answer opens with "CAPTURE UNAVAILABLE:",
  treat that lane as uncaptured and say so in the run record.
- **Declare `midRunInput` honestly.** When you declare a lane's surface
  via `--surfaces`, use the object form `{"label": "...", "midRunInput":
  true}` for any surface that will need the user again mid-run (driven
  windows with expiring approvals, code prompts, taps). The plan will
  warn the user in plain words, and the run will REFUSE to start unless
  you pass `--accept-mid-run-input` — pass it only when the user has
  explicitly accepted that cost after seeing the warning. Default move:
  re-staff the duty to a hands-off surface instead.
- **Preflight now includes capture.** Before showing a plan, confirm for
  each surface: sign-in, attachment delivery, generation, and that the
  lane can write its capture file (or has a proven file route back).

## Step 0d — agree the fallbacks and the clock (Dec 18, 2026, night)

- **Fallbacks are asked, not improvised.** In Step 0, after staffing,
  ask which fallback routes you may use WITHOUT asking again if a
  primary route fails (shell route to their machine, driven window
  instead of the program, web chat instead of the app). Declare them
  per lane in `--surfaces` as `{"label": "...", "fallback": {"label":
  "...", "midRunInput": false}}`. They are hashed into the planId, so
  the user's approval covers them — and ONLY them. A failure whose
  fallback was not approved still stops the run for a decision.
- **Every lane has a clock.** Declare `budgetSecs` for host-driven
  lanes (program lanes default to the backend's 300s hard timeout).
  The plan states the budget out loud. When a step exceeds it, the
  step is stalled: fire the approved fallback or stop and report the
  partial result immediately. Never let a run sit silent — report at
  every lane boundary and at every budget breach, unprompted.
