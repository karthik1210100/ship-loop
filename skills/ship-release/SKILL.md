---
name: ship-release
description: >-
  Ship a finished, reviewed web-app change: confirm review and QA passed, sync with the base branch and rerun the
  suite against the baseline, bump the version and write the CHANGELOG, fix the docs the change made wrong, open the
  pull request, run the deploy gates, and stop for a human yes at the one step that cannot be undone (the merge or
  push to a deploy branch), then run the smoke tests. Use it when someone says "ship it", "create the PR", "release
  this", "cut a version", "deploy", "land this", "send it", or a change has passed review and QA.
license: MIT
metadata:
  version: 1.0.0
---

# Ship release

Everything before this stage can be redone. A push to a deploy branch cannot: it builds, deploys, often migrates,
and on some environments it moves real money. So this stage does all the reversible work itself and puts one
question to a human, with the facts on one screen.

| Reads | Writes | Next |
|---|---|---|
| the branch, the change folder (`spec.md`, `review.md`, `qa.md`, `gates.md`), `docs/ship-loop/facts.md` | the CHANGELOG entry and version bump, the pull request, `ship.md` in the change folder | weekly-retro at the end of the week; incident-rca if anything broke |

## Steps

1. **Ready?** The review verdict is MERGE, QA has no open blocker, the matrix is green. If not, say which and stop.
2. **Sync.** Fetch, bring in the base branch, rerun the suite, compare the failing set with the baseline from
   `tests.md`. A new failure stops the ship.
3. **Version.** Semantic versioning from what changed: a fix is a patch, a feature is minor, a breaking API change
   is major. Bump wherever the project keeps it (`VERSION`, `package.json`, a gem version file).
4. **CHANGELOG.** In the user's words: what they can do now, what got fixed. Then a **For operators** list: new env
   keys, migrations (destructive ones named), manual steps, the rollback.
5. **Docs.** Fix every README, API doc, AGENTS.md or facts line the change made wrong, in the same pull request.
6. **Pull request.** Push the feature branch (not a deploy branch) and open the PR: what and why, link to the spec,
   the matrix counts (allowed and refused rows), screenshots for screens, migrations and env changes, the rollback,
   the gate verdicts. Do not merge it.
7. **Gates.** Run deploy-gates before the deploy. BLOCKED: fix and rerun. NEEDS-YES: carry its items into step 8.
8. **The yes.** Merging into or pushing to a deploy branch, or starting a deploy, needs the user's explicit yes in
   this session. Ask once, with:

   | Branch | Deploys to | Money | Migrations | Env changes | Rollback |
   |---|---|---|---|---|---|

   A yes for one deploy is not a yes for the next. The agent-guardrails hook asks again at the push itself, which is
   fine: that is the same question with the command in front of the human.
9. **After the deploy.** Run the deploy-gates smoke tests. A failure means stop, report, and propose the rollback,
   which is a deploy and needs its own yes.

## ship.md

Version, PR link, the gate verdicts, who said yes to what, the deploy time, the smoke table, and anything left for
operators.

## Rules

- Never merge a pull request or push to a deploy branch on your own judgment, however green everything is.
- Never deploy to an environment with live money without a yes that names that environment.
- A hotfix goes through the same steps, smaller. Skipping the gates is how one incident becomes two.
