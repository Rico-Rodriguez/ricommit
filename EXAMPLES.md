# Ricommit — what you actually do with it

*For non-coders. You don't run this yourself. Your agent does.*

## The one thing you say to your agent

Copy this to Muse, Dots, Grok, a Gemini agent — whichever agent you
already talk to:

> Install Ricommit from https://github.com/Rico-Rodriguez/ricommit,
> load its skill (skill/SKILL.md), and set it up for me. You do the
> installing and connecting. I'll only approve each service's own
> sign-in when it pops up. No API keys — if a step asks for one, stop
> and tell me instead.

That's the whole setup conversation. After that you never open
Ricommit, never open the other helpers, and never copy-paste between
them again.

## How every run starts — your agent checks in first

Ricommit's first rule is that your agent works with *your* AIs, the
way *you* say. So before anything runs:

- **First time, your agent asks you** — which AIs or subscriptions
  do you have, and how may it use them: the programs on your
  computer, web chats in your browser, or through other agents? Is
  anything off-limits? It does not go poking around your machine or
  accounts before you answer.
- **Then it checks only what you named**, and tells you plainly what
  it found: signed in, blocked, not proven yet.
- **You pick who does what.** Which helper drafts, which one
  critiques, which one makes the final call. (You can also say "you
  pick" — that's your choice too, and it's written down as yours.)
- **Every run, it shows you the plan first**: the job, how many
  rounds at most, who does each part, where each one runs, and the
  estimated usage. Nothing runs until you say yes — every time, no
  exceptions. If the plan changes, it asks again.

The examples below all start this way. The "what happens backstage"
parts begin after you've seen the plan and said yes.

## Example 1 — the cover letter (the original Reddit problem)

**You say:** "Use Ricommit to draft and sharpen my cover letter for
this job posting."

**What happens backstage:** the drafter writes it, the critic tears
at it, the drafter revises with the critique in hand.

**You get:** the revised letter, plus one line where they disagreed.
Honest note: where the letter needs facts only you know (your real
numbers, your real examples), the reviser leaves a clearly marked
fill-in blank instead of inventing them. In the real run this page is
based on, that meant a strong letter with a few blanks for the facts
only the applicant could supply. The split in that run was this:
"the drafter treated your three facts as enough; the critic said
they prove eligibility, not performance — the reviser sided with the
critic" — and it's saved in your decision log.

**Without Ricommit:** 40 minutes of you being a clipboard between
two browser tabs.

## Example 2 — red-team a plan before you spend money

**You say:** "Red-team my plan to quit and start a food truck."

**What happens:** one helper attacks the plan, another checks the
numbers and assumptions, your agent synthesizes what's actually
weak vs. what's just scary.

**You get:** one answer, the real disagreements flagged, and a log
entry you can revisit when you're deciding for real.

## Example 3 — second opinion on a quote or contract

**You say:** "Get me a second opinion on this contractor quote."

**What happens:** two helpers assess it independently — they do NOT
see each other's take, on purpose — then your agent merges them.

**You get:** where they agree (safe signal), where they conflict
(the part worth your attention), and one recommendation.

## Example 4 — meeting prep

**You say:** "Prep me for tomorrow's performance review."

**What happens:** one helper briefs you from your notes, another
plays sparring partner and asks the hard questions your manager
might ask.

**You get:** a one-page prep and the questions you'd rather hear
tonight than tomorrow.

## What you will never be asked to do

- Paste an API key, create a developer account, or open a console
- Install anything yourself, or configure anything
- Open Claude / Gemini / Codex / Grok yourself during a run
- Copy-paste anything between services — that job is gone

Your jobs, all of them small: answer the first-time questions about
which AIs you have and how your agent may use them; approve a
service's own sign-in prompt when your agent brings one to you;
pick who does what (or say "you pick"); say yes to the plan before
each run; and make the final call when your agent shows you a
disagreement.
