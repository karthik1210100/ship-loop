---
name: weekly-retro
description: >-
  Run a weekly engineering retrospective from evidence rather than memory: what shipped, the fix and revert rate,
  the files that keep changing, how much of the change was tests, the incidents, and for every miss the stage that
  should have caught it, ending in at most three changes for next week, including changes to the skills, gates and
  facts themselves. Use it when someone asks for a retro, "what did we ship this week", "how did the week go", a sprint
  review, a weekly summary for the team, or wants to know where the bugs keep coming from.
license: MIT
metadata:
  version: 1.0.0
---

# Weekly retro

A retro from memory finds whoever is loudest. One from evidence finds the stage that keeps leaking: the spec that
never names refused paths, the gate nobody runs, the file that needs a fix every week. It ends with three changes at
most, because a list of ten gets none done.

| Reads | Writes | Next |
|---|---|---|
| git history (through the script), the incidents folder, change folders shipped this week, last week's retro, `docs/ship-loop/facts.md` | `docs/ship-loop/retros/<yyyy-mm-dd>.md` (or `paths.retros`) | next week's work |

`SKILL_DIR` below is the folder this SKILL.md is in.

## Steps

1. **Numbers.** The script reads git and the incidents folder and writes nothing. Dates are `YYYY-MM-DD`; with none
   it takes the last seven days:

   ```bash
   bun "$SKILL_DIR/scripts/retro-stats.ts" --root . --since 2026-01-05 --until 2026-01-11
   ```

   It gives commits, fixes, reverts, incidents, the test share of changed lines, the ten most changed files, and the
   fix and revert commits. No per-person numbers, on purpose.
2. **Shipped**, in users' words, from the merged pull requests and change folders.
3. **Misses.** For every fix, revert and incident:

   | Miss | How it was found | Stage that should have caught it | Why it did not |
   |---|---|---|---|

   Stages: spec (a refused path never written), plan (a threat not modelled), test matrix (a direction missing),
   review, QA, deploy gates, smoke tests, guardrails.
4. **Hot files**: a file that is both changed often and fixed often wants tests or a redesign, not another patch.
5. **Last week's changes**: did each happen, and did it work?
6. **Three changes at most**, each with an owner and how you will know it worked next week. A change to a skill, a
   gate or the facts file counts, and is often the best one: add the trap, tighten the matrix rule, bump the skill's
   version and note it in its CHANGELOG.

## The retro file

The numbers table from the script, Shipped, Misses, Hot files, Last week's changes, This week's three changes. One
page. The team reads it in five minutes.
