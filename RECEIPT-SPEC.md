# Spec — Portable Decision Receipt

Status: BUILT Dec 22, 2026 (owner approved the spec and the summary
default the same day). Implementation: src/receiptEnvelope.js, the
`receipt` command in bin/ricommit.mjs, tests/receipt.test.js.
Two semantics were settled during the build and are recorded inline
below: the hash covers the emitted payload, and a payload that does
not hash to its own envelope verifies as "none" outright.
Amendment (Dec 22, 2026, from the Helperpass red-team loop run
against the product itself): receipt format v2. The v1 hash covered
the payload only, so a receipt's share level or chain link could be
altered without failing verification. The v2 hash binds the envelope
fields (version, kind, decision id, date, share level, chain link)
together with the payload. v1 receipts still verify under the legacy
rule. The same loop narrowed the copy: verify means consistency with
the record on the owner's machine, and the what-crossed view now
speaks of what a run did not send rather than what never left the
machine.
Origin: launch-week feedback. Three unrelated commenters on the Dec 21
r/ClaudeAI launch post named the record, not the orchestration, as the
value: "the log is the product" (u/DMAE1133), a wish for "a built-in
audit trail" (u/Specialist_Seat_3950), and a request to see what crossed
and what got redacted (u/mossaicc). This spec makes the decision record
portable and tamper-evident, so it can travel into the places decisions
get defended: a pull request, a doc, a chat thread.

## What already exists (do not rebuild)

- `src/decisionLog.js` — every run outcome is logged (completed, failed,
  partial, capped) with: brief, recipe name, per-lane recommendations
  (provider, role, stance), synthesis, disagreement and agreement detail
  with per-lane positions, final call, outcome, plan id + manifest hash,
  the recorded consent behind the approval, executed lanes, attachment
  metadata (never contents), and unparsed-lane warnings. Receipt tokens
  and evidence tail-lines are stripped at the door.
- `src/report.js` + the `report` command — renders one entry as a
  shareable one-page review record (Markdown + self-contained HTML, no
  external assets, everything escaped, gaps printed rather than hidden).
- `src/receipts.js` — *delivery* receipts: per-lane tokens proving a
  lane received its packet. Different thing. This spec is about a
  *decision* receipt: proof of what was decided, by whom, from what.

## The gap

The review record is a file on the owner's machine. It has no stable
identity, no integrity check (a reader cannot tell whether it was edited
after the run), no redaction control (sharing it shares everything,
including the full brief), and no machine-readable form another agent
could ingest as the brief for the next run. The receipt is the envelope
that fixes those four things around the existing record.

## Design

### 1. New command: `receipt`

```
ricommit receipt --decision <id|latest> --share <full|summary|minimal> [--chain <decisionId>] [--out <dir>]
```

- Renders from the same decision-log entry as `report` (one source of
  truth; `report` stays the internal full review page).
- Emits three files into the out dir (default `data/receipts/<id>/`):
  - `receipt.md` — the paste-anywhere form (PR description, doc, chat).
  - `receipt.html` — the same content as a self-contained page
    (existing renderer rules: no external assets, everything escaped).
  - `receipt.json` — the machine-readable twin (see §4).
- Output JSON to stdout mirrors the other commands:
  `{ ok: true, command: "receipt", decisionId, share, hash, paths }`.

### 2. The envelope (what makes it a receipt)

Every rendered form carries a header block:

- **Decision id** and **date** (from the entry, unchanged).
- **Content hash**: SHA-256 over the canonical JSON of the emitted
  payload (the entry after the share-level filter, keys sorted at every
  depth; `src/receiptEnvelope.js`). Hashing the payload rather than the
  raw entry is what lets a recipient verify a receipt on its own, and
  lets the log check re-derive the same payload from the stored entry
  at the same share level. Printed in the header as
  `sha256:<first 16 hex>` with the full hash in `receipt.json`.
- **Plan manifest hash** (already stored on the entry) — ties the
  receipt to the approved plan it came from.
- **Consent line**: who approved and with what words, when consent is on
  record; when it is not, the receipt prints the gap, following the
  report renderer's existing honesty rule.
- **Chain link** (optional, §5).

Tamper-evidence, honestly scoped: the hash proves the receipt matches
the entry on the owner's machine at render time, and that two copies of
a receipt are identical. It does NOT prove the entry itself was never
edited before rendering — there is no signing key and no external
witness in v1 (see Non-goals). The receipt copy must say "matches the
record on the owner's machine", never "verified" or "certified".

### 3. Share levels (redaction control)

The point of a receipt is leaving the machine, so what leaves is a
choice, defaulting to the least that still proves the decision:

- `full` — everything the review record shows today: brief, per-lane
  positions, disagreements and agreements, synthesis, final call,
  outcome, gaps.
- `summary` (DEFAULT) — brief's first line only, the lanes by provider
  and role (no position detail), disagreement count with topics (no
  stances), synthesis, final call, outcome, status, gaps.
- `minimal` — final call, outcome, date, decision id, hash, and the
  disagreement count. The "I can prove a decision happened and what it
  was" form, for contexts where the reasoning itself is sensitive.

Redaction is render-time only: the log entry is never modified, and the
receipt states its own share level in the header ("Share level:
summary — positions and brief detail withheld"). Withheld material is
named, not silently absent, per the renderer's gaps-printed rule.

### 4. Machine-readable twin

`receipt.json` is the entry filtered by the share level, plus the
envelope fields (`receiptVersion: 1`, `decisionId`, `hash`, `share`,
`chainedFrom`). The HTML form embeds the same JSON in a
`<script type="application/json" id="decision-receipt">` block, so a
single shared HTML file is both the human page and the ingestible
record. Another agent handed a receipt can read the chain state from it
without the sender's log.

### 5. Chain link

`--chain <decisionId>` records `chainedFrom` in the envelope: this
decision explicitly continues an earlier one. Rendered in the header as
"Continues decision <short-id> — <that decision's final call, first
line>". No graph, no traversal, no automatic linking in v1 — a receipt
names its parent, nothing more. (Automatic chaining and chain views are
the follow-on "chain continuation" flow, out of scope here.)

### 6. Verification

```
ricommit receipt --verify <path-to-receipt.json>
```

Recomputes the hash from the receipt's own payload and compares it to
the hash in its envelope; if the receipt's decision id exists in the
local log, also compares against the payload re-derived from the
stored entry at the same share level. Prints `match: self | both |
none`. A payload that does not hash to its own envelope is `none`
outright, even if the envelope hash matches a real entry — otherwise a
tampered payload could ride on a genuine hash (caught by the build's
own test suite, Dec 22). This is what a recipient's agent runs before
trusting a receipt as a brief.

## Schema changes

Two additions, both optional and absent on old entries (which must
still render at every share level):

- None to the log entry itself. The envelope is computed at render
  time; `chainedFrom` lives only in the receipt, not the log.

## Tests (new file `tests/receipt.test.js`, added to the test script)

1. Hash is deterministic: same entry, two renders, identical hash;
   one changed character in any rendered field changes it.
2. Share levels strip exactly what §3 says: `summary` output contains
   no stance text and no brief beyond its first line; `minimal`
   contains no synthesis.
3. Withheld material is named in the output for `summary` and
   `minimal` (the share-level line is present).
4. Escaping: a brief containing HTML/script markup renders inert in
   both md and html forms (extends the report renderer's rule).
5. Old entries (no plan, no consent) render at all three levels with
   gaps printed.
6. `--verify` returns `self` match on an untampered receipt and `none`
   after a one-character edit to the payload.
7. The embedded JSON block in the HTML parses and equals
   `receipt.json`.

## Non-goals (v1)

- No hosting, no public links, no server. A receipt is files the owner
  (or their agent) drops where they choose. Hosted, resolvable receipt
  URLs are a separate product decision.
- No digital signatures or key management. Hash-only tamper evidence,
  honestly labeled.
- No what-crossed / redaction-diff view (that is the second spec in
  this series; it reads the same record but answers a different
  question).
- No changes to `report`, the log schema, or any run behavior.

## Open questions for the owner

1. ~~Default share level~~ — DECIDED Dec 22, 2026: `summary` is the
   default (positions and brief detail withheld unless the owner
   explicitly asks for `full`).
2. Hash in v1 at all, or ship levels + chain link first and add the
   envelope hash later? (Specced as in v1; stands unless the owner
   says otherwise.)
