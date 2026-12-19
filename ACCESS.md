# How your agent reaches your other AIs — the plain-words version

Ricommit never needs your passwords or any API keys. Your agent reaches
each helper through access **you** already have, and you stay the one
who signs in. This page is what the host agent explains in Step 0,
before asking which helpers to use — because "which AIs do you have?"
is only half the question. The other half is "how may I reach them?"

## The routes, best first

Start where you already are. If your helpers are web chats in your
browser — the way most people have them — that is a normal, working
setup, and your agent uses those. The list below ranks the routes by
how sturdy they are **when more than one exists for the same
helper**. It is never a list of things you must go install.

**1. The helper's own program on your computer (sturdiest).**
Most AI services offer a small program (a "CLI") that runs in a
terminal: Codex, Claude Code, Gemini CLI. Your agent runs it directly,
hands it the packet, and gets the answer back as text — no windows, no
clicking, nothing needs you mid-run. You sign in once, in the
service's own sign-in screen; the agent never sees your password.
*Needs from you: one sign-in per helper, once.*

**2. A tool bridge (MCP).**
Some helpers and apps expose an MCP server — a standard socket an
agent can plug into. Same deal as the program route: the agent talks
to the socket, the service's own login stays in charge. *Needs from
you: approving the connection once, in the service's own prompt.*

**3. Agent to agent.**
If a helper also has its own agent (another Muse, a Grok agent, and
so on), your agent can hand the packet to that agent, which runs it
locally and hands the answer back. *Needs from you: nothing new, if
the two agents are already connected.*

**4. A shell route to your own machine (SSH / WSL).**
If your agent lives elsewhere (a cloud box, a phone), it can still run
the programs on your computer over a secure shell connection — on
Windows, usually through WSL, the built-in Linux layer. This is how an
agent on your phone drives the Codex program on your PC. *Needs from
you: the connection set up once; it can be flaky, so Ricommit treats
it as a transport to verify, not to assume.*

**5. Driving the app window (computer use).**
When a helper exists only as an app or a web chat — no program, no
socket — your agent can open the window and drive it like a person:
click, type, attach files through the real file dialog. It works, but
it is the slowest route and the most fragile: windows go stale,
sessions expire, and some steps ask for your approval tap. Ricommit
marks such surfaces honestly in the plan ("will need you again
mid-run") and prefers any route above this one. *Needs from you:
occasional taps, and patience.*

**6. Remote desktop (last resort).**
Full remote control of your computer (RDP and friends) takes over
your screen and logs you out of your own session. Ricommit does not
use it for lanes when any route above exists. *Needs from you: being
off the machine entirely.*

## What every route has in common

- **You sign in; the agent never holds passwords.** Every route uses
  the service's own sign-in. If a route ever asks the agent for your
  password, that route is wrong — stop.
- **No API keys, no second subscriptions.** Ricommit works through
  the plans and sign-ins you already have. Your existing usage limits
  still apply — a run spends from the same allowance as typing in the
  app yourself.
- **Answers come back as files.** Whichever route a lane takes, the
  helper is asked to write its answer to a named file, so nothing
  depends on reading a screen or copying from a window.
- **You approve the team, once.** Routes are chosen when you staff the
  run (Step 0) and written into the plan you approve. A route that
  will need you again mid-run says so in the plan, before you say yes.

## What to tell your agent in Step 0

Three short answers set everything up:

1. Which AIs you have (ChatGPT, Claude, Gemini, others) and on what
   plans.
2. Which routes are allowed: programs on your machine, web chats,
   agent-to-agent — and which are off-limits.
3. Anything that must never be touched (a work account, a shared
   machine, a helper that costs money per use).

From there the agent verifies only what you named, shows you the
team it proposes, and nothing runs until you approve the plan.

## Fallbacks — agreed before anything fails

Routes fail. The time to decide what happens then is Step 0, not
mid-run. So the agent asks, once:

> "If a route fails halfway, which fallbacks may I use without asking
> again — for example, reaching your computer by the shell route, or
> driving the app window instead of its program?"

The answers are written into the plan you approve, per lane. An
approved fallback is the one substitution a run may make on its own.
Anything you did not approve still stops the run and asks — the agent
never improvises a new route, a new surface, or a new place to store
things mid-run.

## Time budgets — no step waits forever

Every plan carries a clock, stated in the plan itself: each helper
gets a set number of minutes, and the whole job has a total. A step
that runs past its budget is treated as stalled — the agent takes the
approved fallback or stops and reports what it has. What a run may
never do is sit silent while a step hangs; if you are wondering
whether it is done, the run has already failed you.
