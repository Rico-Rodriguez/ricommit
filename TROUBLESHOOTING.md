# Troubleshooting — every failure the host agent hit on Dec 18, 2026, annotated

Ricommit's first real runs were executed by a host agent driving real
surfaces on a real machine. Almost everything that can go wrong did.
Each entry: what it looks like, why it happens, and what to do. Work
the chain in order; ask the user only at genuine decision points.

## Attachments and delivery

**Browser-automation file uploads fail silently.**
Upload attempts through scripted browser control can return success
while nothing attaches — no chip, no error, no file dialog. Never
trust the call; verify the attachment chip is visible in the helper's
composer before sending. If uploads keep failing silently, switch to a
controllable window and the operating system's real file dialog
(verified working for text and images), or fall back to paste-as-text
for text only, labeled as a fallback.

**A helper cannot open a file you granted it.**
File grants can fail invisibly on the helper's side; the helper will
ask for the text. Relaying the text yourself is a substitution of the
approved delivery method — stop and ask the user first.

**Pastes into a driven window are capped (about 4 KiB per call).**
Long packets must go in chunks, and each chunk verified in the
composer before the next. Prefer real file attachment over pasting
whenever the surface allows it.

## Capturing answers

**Clipboard capture across sessions is blocked.**
Device guards refuse pastes of content copied in another session, and
even same-session copy-then-paste can be refused. Do not plan on the
clipboard. Capture by design instead: every packet orders the helper
to write its answer to a named file (see `src/capture.js`), and the
host collects the file.

**App conversation databases refuse to transfer.**
A live app's conversation store (a SQLite `.db`) can fail upload
repeatedly while the app holds it open — and, discovered Dec 18, the
`.db` extension itself can be the blocker: copying the file on the
machine and renaming the copy to `.txt` let the transfer pass, after
which it reads fine with sqlite3. Ladder: (1) ask the helper in its own
chat to write its answer to a plain file in a known folder and fetch
that; (2) copy + rename the database, then transfer; (3) read the
database in place over a shell route.

**Screen-scraping an answer is the last resort, not a route.**
Observations truncate, go stale, and get flagged. If you must read an
answer off a screen, say in the run record that it was captured that
way.

## Driving windows (computer use)

**Control sessions expire between turns.**
Re-activate the app at the start of every turn. Element numbers belong
to one observation only; when a call reports a stale observation,
observe again and act immediately — menus and composers churn.

**Approval prompts may never reach the user.**
Control approvals can time out with the user seeing nothing at all.
When one times out, the honest sentence is "the request did not get
through." Never tell the user to tap a card or check a screen unless
you have evidence it reached them. This is why runs must not depend on
recurring mid-run approvals (see the mid-run-input gate in
`src/plan.js`).

**Clicks go stale; coordinates work.**
Menus that refuse `click_element` often accept a coordinate click
(window-relative, 0–1000) or keyboard activation (Return) on the
focused item. Composer focus that refuses clicks can be won with a
coordinate click in the input area.

**Overlays block the app underneath.**
Toasts and tutorial bubbles in a driven window can eat every click
(`foreground_changed` errors). Do not fight them for long; switch to
another route (a read-only browser view of the same account worked).

**State survives session restarts.**
Attachments and typed text in a helper app persist across control
session restarts. Re-activate and continue; do not start the lane over.

## Machines and shells

**Shell bridges flap.**
SSH through a proxy/tunnel can time out for minutes, then answer in
seconds. A timeout is not "the machine is down." Use short commands,
retry in windows, and never build a run's critical path on a bridge
you have not just seen answer.

**WSL-to-Windows interop can wedge globally.**
Every `.exe` call hangs, including a trivial `whoami.exe` under a
timeout — that control test is how you prove it is the interop layer,
not your command. The cure is a restart only the machine's owner can
do. State it once, plainly, and route around it; do not keep asking.

**Remote desktop displaces the user.**
RDP logs the owner off their own session. Never test or use it while
they are on the machine. Prefer shell and computer-use routes, which
do not displace.

## Helper programs (Door 1)

**A helper CLI can hang on an open stdin.**
`codex exec` reads extra input from a piped stdin and waits. Drivers
must run helpers with stdin ignored/closed and a hard timeout that
kills the process. A health check needs the same hard timeout: a hung
health check once blocked a whole run for 13 minutes (fixed; see
`src/backends/CliBackend.js`).

**"Not signed in" and "no credits" are different failures.**
A CLI may be signed in but out of API credits while the same account's
web plan works fine — they are different pools. Report which pool is
empty. Topping up is the user's decision; never purchase.

**Deepest model tiers may be paywalled per account.**
The top reasoning mode on one surface can sit behind a paid tier the
user does not have (seen on Gemini and Grok). Run the deepest tier the
account actually includes, disclose the downgrade in the run record,
and never buy a tier to complete a lane.

**Accounts differ across surfaces.**
The same helper can be signed in as different accounts in a browser
profile, an app, and a CLI. Conversations are account-bound and
invisible across accounts. Verify which account a surface is on
before sending a lane there or hunting for its output there.

**Model names churn weekly.**
Never pin a vendor model name in a plan or a packet. Ricommit resolves
effort to capability classes at run time (`src/models.js`); record the
class requested and the model that actually served.

## Sign-ins

**Email-code sign-in: ask once, for the code only.**
When a surface signs in by emailed link or code, the user is the only
source. Ask once, with everything else already staged, and use the
code immediately — codes expire and slow replies lose the flow.

**Passkeys and biometrics need the user's touch.**
A Windows Hello / passkey prompt is completed by the user on their
machine. Stage everything, ask once, and continue the moment they
confirm.

**Live-chat panes may not auto-scroll.**
In embedded support/agent chats, new replies can sit below the fold
looking like silence. Scroll the pane before concluding nobody
answered, poll every few seconds, and reply within the same minute —
agents drop slow conversations.

## Publishing and hosting

**A custom domain is not HTTPS.**
Setting a domain on GitHub Pages does not mean the certificate
provisioned; the site can sit broken behind a browser privacy error
while the page file is perfect. After any publish, load the live URL
yourself and check the certificate and the content before saying
"live." If the cert is stuck mid-issuance, the Pages settings page
shows it; enforcement can only be enabled once the certificate is
active.

**Local DNS answers can be proxy artifacts.**
Behind an egress proxy, `dig` may return intercept addresses instead
of the real records. Verify DNS through a public resolver (for
example dns.google's JSON API) before concluding records are wrong.

**Snapshot pushes are not git pushes.**
The connector push route uploads file snapshots: UTF-8 files only, no
deletions, no history. Paths go in a NUL-delimited list. Anything the
snapshot cannot express (renames, deletions, modes) needs a real git
route.

## The meta-rule

Every failure above was survivable. The unforgivable version of each
is the silent one: the upload that "worked," the approval that
"waited," the lane that "ran." Verify receipts, name downgrades, and
report the chain you actually climbed.
