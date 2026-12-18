# Real demos

Every run below actually happened. Each says which door it used and
which model family ran each duty — no simulated output is presented as
real, and same-family runs are labeled as such. Full lane texts live in
the run records linked from each section (kept with the project; ask
the repo maintainer if a link is stale).

Note on method: these runs were orchestrated by the host agent
through the doors named, before the skill packaging
(`skill/SKILL.md`, `bin/ricommit.mjs`) and the plan/approval gate
existed. They demonstrate the workflows. Runs today go through the
Step 0 → plan → approval flow the skill mandates (see AUDIT.md's
case-study section for why that gate exists).

## The workflows, live

### 1. Draft → Critique → Revise — a cover letter
Door: agent-to-agent. Duties: drafter, critic, reviser (same model
family, separate sessions). The critic's core finding: the brief's
three facts proved eligibility, not performance. The reviser sided
with the critic and converted each missing fact into a fill-in blank
instead of inventing numbers. The disagreement was real and is quoted
in EXAMPLES.md.

### 2. Second Opinion — a contractor quote ($18,500 bathroom remodel)
Door: agent-to-agent + web chat (last resort, used deliberately).
Take A: Muse. Take B: **real Gemini**, in its own web app. A genuine
split: Gemini priced the job against a national range and named
waterproofing systems; Muse refused to judge the number without
scope detail. Synthesis: get waterproofing and exclusions in writing,
hold 10-15% back.

### 3. Red Team — a food-truck plan, and Ricommit itself
The food-truck attack produced the causes of death (undercapitalization,
no proven demand, operational collapse) quoted on the landing page.
The self-audit (AUDIT.md) ran this workflow on Ricommit across three
rounds with internal attackers plus ChatGPT, Gemini, and Grok — with
the actual files attached in round 3.

### 4. Meeting Prep — a kitchen contractor meeting
Door: agent-to-agent. Briefer + sparring partner. The sparring partner
sharpened the briefer on four computed splits (budget anchoring,
payment structure, itemization, deadline pressure) and added what the
brief missed: ask for a *problem job* reference, get his measurements
in writing, ask what one cabinet grade down costs.

### 5. Research → Second Opinion → Synthesis — heat-pump water heater in Hawaii
Door: agent-to-agent. The researcher recommended the heat pump with a
1.9-year payback. The second opinion struck the headline (the
incremental cost was not derivable from the research's own ranges) and
flagged possibly stale incentives. The synthesis ruled: direction
survives, precision doesn't — payback honestly restated as 2-5 years
before incentives, with a six-item verification checklist.

## Configuration demos

### Effort: Quick vs Deep on the same question
"Is a $1,900 extended warranty worth it on a 3-year-old car at 45k
miles?" — Quick answered in ~90 words (verdict + 2 reasons). Deep
produced the full expected-value analysis: expected payout ~$600-$800
against the $1,900 premium, the two layers of dealer/administrator
markup, the self-insurance alternative (~$1,100-$1,400 expected
advantage), flip conditions by brand, and 10 exact questions for the
seller. Same verdict, very different evidence — effort buys depth,
not a different answer's direction.

### Attachments change the packet, not just the prompt
Demos 4 and 5 ran with files attached to duties (the prep sheet to
the sparring partner; the research and critique to the synthesizer).
The host keeps the whole picture; each duty received exactly the
files its packet minimum declares (see PACKET_MINIMUMS in
src/recipes.js) — the critique a duty never saw cannot leak into it,
and the second-opinion lane in a Second Opinion run gets the brief
only, on purpose.

### Assignments are data
Every run above used the workflows' default duty assignments. Any
duty can be reassigned per run — a different helper, a different
effort — by the user in words to their agent, or in the demo window's
"Who does what" panel. The estimate preview reprices the run that
will actually execute (assignments + attachments included).

## A first benchmark (n=1, labeled as such)

One brief, two production methods, one blind judge:
- **Single model**: one strong answer to a mortgage-refinance
  question ($410k, 7.1% → 6.2%, $6,800 costs, 5-year stay).
- **Committee**: Second Opinion workflow (primary + independent
  second + synthesis).
- **Judge**: Gemini, blind, both answers uploaded as anonymous
  files. (Its deep tier is paywalled on this account; it judged on
  its standard tier, disclosed.)

Result: math tied 9/9 (both hit the same $244/mo, ~28-month
break-even, ~$11,700 net). Committee won caveats 9-8 and
actionability 9-8 — the second opinion added deal-structure advice
the single answer lacked (no-points alternative, keep paying the old
payment to neutralize the term reset, preserve the option to
refinance again). Verdict: act on the committee answer.

Limits, stated plainly: one brief, producers from one model family,
one judge, one ordering. This is a first data point, not proof — the
claim it supports is narrow: on a question where the first answer is
already numerically right, the committee's added value showed up as
execution structure, not arithmetic.
