---
name: incident-rca
description: >-
  Investigate a production or staging incident, or a reported bug, to a verified root cause and a fix that cannot
  come back: stabilise first if money or data is still going wrong, write one evidence brief, run three independent
  read-only triages, keep the verdict whose evidence holds, then report in tables (expected vs actual, the fault chain,
  the change with its blast radius) and start the fix from a failing regression test. Use it when something is broken,
  an error log or bug report arrives, payments or data look wrong, a deploy went bad, or someone says "debug this",
  "why did this happen", "root cause", "RCA", "postmortem", or asks for a fix to a reported bug.
license: MIT
metadata:
  version: 1.0.0
---

# Incident RCA

The first explanation that fits is usually wrong, and an agent handed a theory comes back with it confirmed. So the
investigation starts from facts only, runs three times blind, and keeps the answer whose evidence I can open and
check myself. Then the fix starts as a test, so the same bug cannot come back quietly.

| Reads | Writes | Next |
|---|---|---|
| the report verbatim, logs, the code, git history, `docs/ship-loop/facts.md` | `docs/ship-loop/incidents/<yyyy-mm-dd>-<slug>.md` (or `paths.incidents`) | test-matrix and red-green-build for the fix |

## 0. Stabilise, if it is live

Is it still happening? Is money moving wrongly, or data being damaged? If so, list the ways to stop the damage
(turn a feature flag off, pause a job or queue, roll back) with what each costs. Each one changes production, so
each needs the user's yes. Reading logs, code and read-only queries needs none.

## 1. One brief

The report word for word, the pasted evidence (logs, screenshots, request ids, timestamps), and the area it touches.
Facts only: no hypothesis of yours, so the triages reach theirs blind.

## 2. Three triages

Send the brief to three subagents in parallel. They are read-only: they read code, logs and git history, and run
nothing that writes, runs a test suite against a shared database, or does more than read on a server. Each returns:

- the root cause, in one line;
- the evidence: file:line, log lines, command output;
- the fix;
- what would prove it wrong.

No subagents available? Do three separate passes, each starting from the brief alone, and write each down before
starting the next.

## 3. Select

Open the cited evidence yourself. Keep the verdict whose evidence holds; two that agree beat one. If none holds, or
all three differ, the result is **unresolved**: report all three and what would settle it.

## 4. Report

Tables first; every cell holds evidence or `unknown: <what would settle it>`.

```markdown
| Problem | Why it is a problem | Benefit of fixing |
|---|---|---|

| Expected | Actual | Steps to reproduce |
|---|---|---|

Root cause: <one line> — <file:line>
Fault chain, for a cross-component fault, marking the break: Browser → API → Job ✗ Payment provider

| # | Change | File | Why | Blast radius (env · DB) |
|---|---|---|---|---|

| Triage | Root cause | Evidence | Agrees with chosen? |
|---|---|---|---|
```

For an incident, add the timeline (UTC: started, detected, mitigated, resolved), the impact (users, money, records),
and how it was detected. Look for every other affected record before closing: the read-only query that finds the
same pattern, gaps in ids or log lines, and the provider's delivery history; put the query in the report.

## 5. The fix

1. The reproduction becomes the first failing test, in both directions: the bad case no longer does harm, the good
   case still works. Show it red.
2. Then the fix, through red-green-build, and the normal review and gates.
3. Repairing production data is a script file in the change folder, not a sentence in the report: it corrects
   every side in one transaction (the ledger entry and the balance together), refuses to run twice, has a dry run
   that prints what it would change, and is run by a human after review. Agents do not write to production
   (agent-guardrails denies it).

## 6. Make it not come back

For each thing that let it through (no test for the refused path, no gate, no alert, a missing fact), one action
with an owner. If it can bite again, add a one-line trap to the facts file.

## Rules

- Never fix a money incident by loosening the money safety settings (retry counts, locks, the time-to-live on
  pending attempts). They are usually why it was not worse.
- Name the blast radius of every proposed change: which environment, which database.
- Blame the system, not a person. The report is about what made the mistake easy.
