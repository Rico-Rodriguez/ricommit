# Self-audit — Ricommit, run through Ricommit

On Dec 18, 2026, Ricommit was audited using its own framework: a Red Team
workflow with three independent attackers — two on the host agent's side
(one on the product/plan, one on the code/architecture) and one from a
different model family entirely (Gemini, asked directly in its web app).
The host synthesized. Then the fixable holes were fixed the same day.
This file is the record, kept in the repo on purpose.

## Where the attackers converged

1. **The transport is the product, and it isn't live yet.** All three
   attackers ranked this first or second. The workflows, caps, log, and
   disagreement view are built and tested, but no fully self-serve live
   run has happened: the CLI backend exists, no helper is signed in.
   Until one real lane runs end to end on a user's own sign-in, the
   hardest claim is unproven. (One attacker aimed this at web-session
   automation and account bans; that describes door 3, the last resort.
   Door 1 is the vendors' own CLIs in their sanctioned headless modes.
   The ranking still stands: prove door 1 live, once, for real.)
2. **The disagreement view does not exist for live runs yet.** The CLI
   backend returns free text; claims parsing is unimplemented, so for
   real helpers the view had nothing to compute — and worse, an empty
   result could be misread as agreement.
3. **Prompt-channel contamination.** Briefs, attachment contents, and
   chained outputs share one prompt stream with the workflow's
   instructions. A poisoned document or a poisoned draft can steer
   later duties, and the log can launder that into "consensus."
4. **Provenance is softer than the log implies.** Aliases move, Codex
   is unpinned by design, and a rejected Gemini model falls back to the
   provider default. The record must show what actually ran.
5. **The localhost server was an unauthenticated control plane** that
   spends the user's subscription quota.
6. **No evidence the committee beats the individual.** No benchmark yet
   shows a Ricommit workflow beating one strong model given the same
   budget. "More perspectives" is currently an aesthetic claim.
7. **Packet slicing is an editorial act.** The host decides what helpers
   see; a critic cannot challenge evidence it never received. Minimum
   packet contents per duty are not yet defined.
8. **Platform paradox.** Host agents capable enough to run Ricommit are
   growing native delegation. Ricommit's durable edge, if any, is
   cross-vendor independence and a user-owned decision record — not the
   recipes themselves, which are copyable prompt patterns.

## Fixed the same day (this commit)

- **Placeholder hijack:** workflow placeholders now resolve before user
  content is inserted; a brief or attachment containing `{previous}`
  stays literal data. (Test: "user content cannot hijack workflow
  placeholders".)
- **Injection framing:** attachment blocks are labeled as data, not
  instructions, with an explicit ignore-instructions line, and a
  truncation notice when a file was cut.
- **Disagreement honesty:** live free-text lanes now report as
  *unparsed*, and the run carries a note that absence of flagged
  disagreements does NOT mean agreement. (Test included.)
- **Attachment evidence:** the manifest now records size, a SHA-256
  prefix, and a truncation flag — the log can show what was actually
  reviewed without storing contents. Total attachment budget per run
  capped at 60,000 characters.
- **Server guard:** non-GET requests are refused unless the Host is
  localhost and any Origin matches it (blocks hostile-webpage and
  DNS-rebinding run triggers); concurrent runs capped at 2.
- **Decision log durability:** saves are atomic (temp file + rename),
  so a crash mid-write cannot corrupt the history.

## Still open, honestly

- Flip one live lane (a helper sign-in) and run the full loop for real.
  This is the project's #1 task; everything else is polish until then.
- Parse live helpers' free text into claims so the disagreement view
  works on real output.
- A benchmark: Ricommit workflows vs one strong model, same budget,
  scored blind. Without it, hole #6 stands.
- Prompts currently travel as CLI arguments (visible in local process
  listings). Moving them to stdin where each CLI supports it is queued.
- Define minimum packet contents per duty (what a critic must always
  receive) to blunt hole #7.
- Claude/Gemini CLIs have no sandbox flag equivalent to Codex's
  read-only mode in this adapter; their local permissions are the
  user's own CLI configuration. Documented here rather than hidden.

## Round 2 — with the evidence attached (Dec 18, 2026)

Round 1's attackers got a text description; the user called that out —
a critic cannot challenge evidence it never saw. Round 2 attached the
actual code, the docs, and the live run records, and added two genuinely
external models: ChatGPT (real session) and Gemini round 2. Attackers
A2/B2 were still same-family sub-agents — recorded here as a finding
about the audit itself: only the Gemini and ChatGPT lanes carry
transport-level attribution.

### Converged findings (independent attackers, same holes)

1. **Live mode could not run the product's own default recipes.** The
   CLI backend was bound to one provider; recipes mix providers per
   step; one signed-in helper = a throw on the first cross-provider
   step. Found by B2 in the code AND independently by ChatGPT from the
   architecture description. **Fixed:** RoutingBackend multiplexes
   per-provider CLI backends behind the one interface.
2. **Usage accounting was fabricated by omission.** Live lanes reported
   tokensUsed 0; the attached estimate described the recipe defaults,
   not the assigned run. **Fixed:** CLI lanes report a size estimate;
   the estimate now honors assignments and attachment sizes.
3. **The disagreement view manufactured evidence.** Claims were counted,
   not lanes: a lane agreeing with itself read as consensus, a lane
   refining across rounds read as conflict. **Fixed:** positions are
   per-lane (last claim per topic), rounds never pooled, a single lane
   is neither consensus nor conflict.
4. **Provenance stamps asserted what execution didn't prove.** The
   health check could match "Not logged in" as logged in; binary
   presence counted as a verified sign-in for two providers; the model
   fallback triggered on any error containing "model"/"invalid" and
   still stamped the requested class. **Fixed:** negation checked first;
   claude/gemini report `unverified` until a real run proves sign-in;
   fallback triggers only on genuine model-rejection messages and the
   lane carries a note that its class is requested, not verified;
   Gemini candidates are now tried in order (the list was dead code).
5. **Prompt-channel contamination, wider than round 1 framed it.** The
   brief and chained outputs were unframed; placeholder substitution
   rescanned inserted outputs. **Mitigated:** single-pass substitution
   (inserted text is never rescanned); brief and prior outputs framed
   as data on every lane. Still NOT a boundary — ChatGPT's transitive
   injection scenario stands; structured inter-step schemas remain the
   real fix and are future work.
6. **Correctness floor.** Rounds of 0/negative/fractional "completed"
   empty runs; unknown provider strings flowed into the record; the
   engine mutated backend-owned result objects; the brief had no size
   cap; the attachment hash identified the original file, not the
   slice helpers saw; a budget-exhausted attachment vanished silently.
   **All fixed** (validation, cloning, 20k brief cap with a truncation
   flag, hash over the sent slice, explicit not-sent marker).
7. **The docs oversold the evidence (A2).** EXAMPLES promised "the
   final letter"; the real run delivers a strong letter with fill-in
   blanks for facts only the applicant knows. **Fixed in the docs:**
   the example now says exactly that, and its disagreement line quotes
   the real run's actual split. The README's run instructions pointed
   at the author's own workspace path — fixed.

### Still open after round 2

- Everything from round 1's open list (live lane sign-in, claims
  parsing for free-text lanes, the benchmark, argv-to-stdin transport —
  ChatGPT added that a single argv string caps around 128 KiB on Linux,
  which our per-step prompts can exceed; localhost session token —
  ChatGPT's point that origin checks are not authentication).
- Gemini round 2's sharpest cut stands: the showcase runs were
  orchestrated by the host agent, so they prove the *workflows*, not
  the *shipped machinery*. Only a self-serve live run through the
  routing backend closes that — it is the project's #1 task.

## Round 3 — files uploaded, deepest modes (Dec 18, 2026)

The user caught round 2's externals running on pasted excerpts at
default web tiers. Round 3 uploaded the actual packs as file
attachments and set the deepest mode each account allows:

- **ChatGPT** — code pack uploaded; deepest tier on his Plus account
  (extra-high reasoning). The only attacker that got both the files AND
  a deep tier.
- **Gemini** — product pack uploaded; its deep tiers are paywalled on
  this account (upgrade dialog), so it ran on Auto, disclosed.
- **Grok** — product pack uploaded; Heavy/Expert are paywalled
  (SuperGrok), so it ran on Fast, disclosed. Its earlier default-tier
  run contributed one strategic finding the others underweighted: the
  no-keys constraint as a distribution problem — most users never have
  signed-in helper CLIs, so demo mode risks being the equilibrium.

### What ChatGPT (deep, real code) found — all fixed

1. **The model fallback could be triggered by the brief itself.** The
   narrowed regex still tested Node's execFile error message, which
   embeds the full command line — brief included — when a CLI fails
   silently. Fixed: classification reads the CLI's stderr/stdout only;
   thrown errors never propagate the command line.
2. **Character budgets do not bound argv bytes.** Multibyte content
   could push one argument past Linux's ~128 KiB limit (E2BIG).
   Mitigated: a byte-aware guard truncates the assembled prompt at
   100 KB with a visible notice. The real fix remains stdin transport.
3. **Quota was spent before predictable failures surfaced.** A bad
   second-step assignment threw only after step one ran, and the
   completed lanes were discarded. Fixed: full-plan preflight before
   any lane runs; mid-run failures return a partial result (lanes,
   usage, failed step) instead of rejecting.
4. **Health could still lie, twice.** The router promoted "unverified"
   to connected:true, contradicting its own detail; and the Codex
   probe's negation missed "Not currently logged in". Fixed: connected
   means verified (usable is a separate flag); a failed probe can
   never certify; the negation covers the phrasing family.
5. **Disagreement reports dropped the round** — a resolved conflict
   looked identical to a live one — and string keys corrupted topics
   containing "@@". Fixed: rounds and step ids are preserved, resolved
   disagreements are marked, keys are structural.

### Gemini/Grok round 3 — convergence, no new code holes

Both re-ranked the known open list as the real story: no self-serve
Door-1 live run yet (the #1 hole for the third straight round), claims
parsing for free-text lanes, the missing benchmark, schema-constrained
packets, argv→stdin, localhost session token, un-sandboxed
Claude/Gemini lanes. Gemini also caught doc drift (README's
architecture section predated the router; the guide's provenance
sentence overclaimed) — both corrected.

### The audit's own scoreboard

Attackers across three rounds: same-family sub-agents (full files),
Gemini (files; deep tier paywalled → Auto), ChatGPT (files; deep
tier), Grok (files; deep tier paywalled → Fast). Every external
attacker has now either had the real files or been honestly labeled
with what it actually ran on.

## The self-improvement loop (Dec 18, 2026, after round 3)

Worked from the audit backlog, in order: stdin transport for Claude
lanes (codex/gemini stdin to be verified at the live run); a claims
parser so live free-text lanes feed the disagreement view (verified
end-to-end on the Meeting Prep and Research demo runs — the engine
computed real splits from real claims blocks); a per-boot session
token for the localhost server (verified: 403 without, 200 with);
minimum packet contents declared per duty; the remaining live demos
(Meeting Prep, Research) run; and a first blind benchmark (n=1,
committee beat single-model on caveats and actionability, tied on
math — recorded with its limits in DEMOS.md).

Remaining, in order: the Door-1 self-serve live run (needs one helper
sign-in — the user has committed to providing Codex sign-in when
asked); stdin verification for codex/gemini at that run; structured
inter-step schemas (the real injection fix); a larger benchmark.
