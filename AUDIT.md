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
