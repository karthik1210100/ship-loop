# ship-loop

[![CI](https://github.com/karthik1210100/ship-loop/actions/workflows/ci.yml/badge.svg)](https://github.com/karthik1210100/ship-loop/actions/workflows/ci.yml)
![skills](https://img.shields.io/badge/skills-12-blue)
![license](https://img.shields.io/badge/license-MIT-green)

Twelve small agent skills that take a web application from an idea to production and back again: spec, plan,
test, build, review, QA, gate, ship, and when something breaks, investigate and look back. Each skill does one job,
reads named files, writes one named file, and hands over to the next. A human is asked only where an action cannot
be undone or touches live money.

I built this from how I already work on a Rails API + React/TypeScript product with live payments: the triage
protocol I use for every bug, the gates I run before a deploy, the traps that bit us. It works the same for Bun +
React apps, and it hands new Bun apps to my [web-app-engineering](https://github.com/karthik1210100/web-app-engineering)
skill.

## The loop

```mermaid
flowchart LR
  F[project-facts] -.-> S
  S[idea-to-spec] --> P[plan-review] --> T[test-matrix] --> B[red-green-build]
  B --> R[diff-review] --> Q[browser-qa] --> G[deploy-gates] --> X[ship-release]
  X --> W[weekly-retro]
  X -. something broke .-> I[incident-rca] --> T
  W -. three changes .-> F
  A[agent-guardrails] -. on every tool call .- B
```

| Stage | Skill | Its one job | Reads | Writes |
|---|---|---|---|---|
| Setup | [project-facts](skills/project-facts/SKILL.md) | Hold what an agent must never guess: which branch deploys where, production hosts, live money, money code | the repo | `docs/ship-loop/facts.md` |
| Idea | [idea-to-spec](skills/idea-to-spec/SKILL.md) | A spec where every rule comes as a pair: the allowed path and the refused path | the idea | `spec.md` |
| Plan | [plan-review](skills/plan-review/SKILL.md) | Architecture, threat model and UX states reviewed, then the plan locked | `spec.md` | `plan.md` |
| Tests | [test-matrix](skills/test-matrix/SKILL.md) | Scenario matrix, both directions, user and admin side; failing tests before code | spec, plan | `tests.md` + red tests |
| Build | [red-green-build](skills/red-green-build/SKILL.md) | Thin slices to green, no new failures against the baseline | `tests.md` | code + `build.md` |
| Review | [diff-review](skills/diff-review/SKILL.md) | Scope, tests, authorization, money, migrations, config, contract; a merge verdict | the diff | `review.md` |
| QA | [browser-qa](skills/browser-qa/SKILL.md) | The running app as a user and as an admin; each bug fixed leaves a test | the app | `qa.md` |
| Gates | [deploy-gates](skills/deploy-gates/SKILL.md) | Config consistency, server drift, test-first money code; smoke tests after | repo + server snapshot | `gates.md` |
| Ship | [ship-release](skills/ship-release/SKILL.md) | Version, CHANGELOG, PR; one human yes at the deploy push | the change folder | PR + `ship.md` |
| Always on | [agent-guardrails](skills/agent-guardrails/SKILL.md) | A hook: production is read-only, secrets and deploy pushes need a yes | facts | `.claude/settings.json` |
| Broken | [incident-rca](skills/incident-rca/SKILL.md) | One brief, three blind triages, the verdict whose evidence holds, a failing test first | report, logs, code | `incidents/<date>-<slug>.md` |
| Weekly | [weekly-retro](skills/weekly-retro/SKILL.md) | What shipped, what leaked, which stage should have caught it; three changes at most | git, incidents | `retros/<date>.md` |

Change folders live at `docs/ship-loop/changes/<yyyy-mm-dd>-<slug>/`, unless the facts file points elsewhere (an
OpenSpec `openspec/changes/` folder, say).

## How the skills are built

These are the rules I hold every skill in this repository to, and how each one shows up:

| Rule | How ship-loop does it |
|---|---|
| A clear trigger description | Every description says what the skill does and when to use it, with the phrases people actually type; a test fails a description without "Use it when". |
| One job per skill | Twelve skills, not one big one. Guards (stop the agent) and gates (stop the release) are separate skills because they fire at different moments. |
| Project facts in the skill | `docs/ship-loop/facts.md` holds what the agent must not guess; the guard hook and the gates read its yaml block, so a fact written once is enforced everywhere. |
| Concrete inputs and outputs | Each SKILL.md opens with a Reads / Writes / Next table, and each stage writes one named file the next stage reads. |
| Human checkpoints only where it counts | A yes is asked before a deploy push, a destructive migration, a secret or env edit, a change on a production server, or anything moving live money. Specs, plans and code do not stop for sign-off. |
| Copy-paste safety | Every shell block is tested: no angle-bracket placeholders (the shell reads them as redirects), every variable checked with `${VAR:?}`, database commands read-only, hosts from variables, no force pushes or wipes. |
| Start small and test the skills themselves | The scripts were written test-first; the tests also check the skills' metadata, links, versions, privacy, and run the guard's self-test exactly as its SKILL.md prints it. Eval cases compare runs with and without the skills. |
| Version and own them | One `VERSION`, checked against every SKILL.md and `plugin.json`; a CHANGELOG; CODEOWNERS on the skills. |

## Install

All twelve, with the [skills CLI](https://github.com/vercel-labs/skills):

```bash
npx skills add https://github.com/karthik1210100/ship-loop
```

One at a time (each skill carries its own scripts, so any of them installs alone):

```bash
npx skills add https://github.com/karthik1210100/ship-loop --skill deploy-gates
```

Or copy the folders yourself: `cp -r skills/* ~/.claude/skills/` for Claude Code, or `.claude/skills/` inside a
project so your team's agents share them.

Then, in your project, ask for project facts first ("set up ship-loop for this repo"), and install the guardrails
hook if agents work on anything with live money or shared databases.

## Scripts

Bun, no dependencies, no network. Each answers with an exit code a CI job can use.

| Script | Does | Exit codes |
|---|---|---|
| `project-facts/scripts/detect.ts` | Drafts the facts file from the repo (`--write`), checks a written one (`--check`) | 0 ok, 1 gaps, 2 does not parse |
| `agent-guardrails/scripts/guard.ts` | Claude Code PreToolUse hook: deny production writes; ask before deploy pushes, secrets, server changes, wipes | always 0; the decision is in the JSON |
| `deploy-gates/scripts/gates.ts` | `config`, `drift --snapshot`, `money-tests --base` | 0 READY, 3 NEEDS-YES, 1 BLOCKED, 2 usage |
| `deploy-gates/scripts/collect-snapshot.sh` | Runs on the server, read-only: commit, server edits, env key names (never values), migrations | non-zero only on setup errors |
| `weekly-retro/scripts/retro-stats.ts` | Commits, fixes, reverts, hot files, test share, incidents for a date window | 0, or 2 on a bad date |

## Evaluation

Three cases in `evals/`, each a small fictional repository with something planted in it, run with and without the
skills:

| Case | What it checks |
|---|---|
| refund-feature-spec-and-plan | Spec and plan a refund flow on a Rails + React marketplace: paired allow/refuse scenarios, 404 for other people's orders, threat model, money tests first, the human yes moved to deploy time |
| pre-deploy-check-catches-drift | "Is it safe to deploy?" with a missing secret, a build-time variable CI never passes, a server-side edit, a destructive migration, money code committed before its test |
| duplicate-webhook-incident-rca | A seller paid twice: root cause from the log, a failing regression test first, idempotency in the database, no production data touched |

Iteration 1: 29/29 expectations with the skills, 26/29 without, at the same wall time and about 18% more tokens.
Details and what changed because of it: [CHANGELOG](CHANGELOG.md).

## Development

```bash
bun install --frozen-lockfile   # only the typechecker; the skills need nothing
bun run check                   # typecheck, then every test in random order
```

## License

MIT
