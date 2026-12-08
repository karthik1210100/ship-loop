---
name: red-green-build
description: >-
  Implement a web-app change test-first, one thin vertical slice at a time, until the failing tests from the test
  matrix pass, without adding a single new failure to the suite, for Rails API + React/TypeScript and Bun + React
  apps. Use it when it is time to write the code: "build it", "implement this", "make the tests pass", "add the
  endpoint", "add the screen", "fix this bug", or when picking up a change already in progress. For a brand-new Bun +
  React app, it hands the scaffold to the web-app-engineering skill.
license: MIT
metadata:
  version: 1.0.0
---

# Red-green build

The tests already say what done means. The build makes them pass in small steps, each one green before the next
starts, and proves at the end that nothing that worked before broke.

| Reads | Writes | Next |
|---|---|---|
| `tests.md` (matrix, red run, baseline), the failing tests, `plan.md`, `docs/ship-loop/facts.md` | the code, the tests turned green, and `build.md` in the change folder (slices, commands run, results) | diff-review |

No `tests.md` yet? Run test-matrix first. A bug fix with no failing test reproducing it is a guess.

## Before the first edit

Record the baseline: the suite's failing set before your change, with a fixed seed, using the test commands in the
facts. On a suite that is already red, "no regressions" means the same failing set afterwards, minus the tests you
meant to turn green. Never compare counts.

## The loop, per slice

1. Pick the next red test, in slice order: data → domain or service → API → user screen → admin screen → jobs.
2. Write the smallest code that turns it green. Copy the project's existing pattern (the file the plan names).
3. Run that test, then its folder.
4. Refactor with everything green.
5. Commit. For money code, the test commit lands first or in the same commit as the code, never after: the deploy
   gate reads the order.

## Money code: prove each guard

For every guard the change adds to money code (an idempotency check, a state check, a lock, a unique index),
remove it, run the tests, and put it back. At least one test must fail. If none does, that guard is untested:
write the test that fails without it. List each guard and the test that catches it in `build.md`.

## Rails API

- Strong parameters per action; finders scoped to the caller; Pundit or CanCanCan policy per action.
- Money in a service object: a transaction, a row lock (`with_lock`) on the balance, an idempotency key with a
  unique index, integer minor units.
- Jobs: idempotent, with `retry` set on purpose; money jobs do not retry blindly.
- Migrations reversible; destructive steps in a later deploy (expand, migrate, contract).
- Error responses in the shape the client already parses; a new shape ships front end and back end together.

## React + TypeScript

- API calls through the app's existing client or request layer, never a raw `fetch` that skips its session header
  and error reporting.
- Every state from the plan's UX table: loading, empty, error, success, permission-denied.
- Nothing secret in `REACT_APP_*`, `VITE_*` or `NEXT_PUBLIC_*`: they are baked into the bundle at build time and
  readable by anyone. A new one also needs the CI build argument, or the deployed app silently runs without it.

## Bun + React

For a new app, use the web-app-engineering skill for the scaffold, the threat model and the performance checks.
For an existing one, follow its structure: routes in `Bun.serve`, `bun test` against a real server on port 0.

## Stop and ask only when

- a test you did not write starts failing and the fix lies outside this change;
- the plan turns out wrong (go back to plan-review rather than improvising);
- the next step is a migration that drops or rewrites data on a shared database.

## Never

- weaken, skip or delete a test to make it pass;
- change money safety settings (retry counts, locks, time-to-live on pending attempts) to make a test pass: those
  settings are usually why a past incident did not get worse;
- point a test or a script at a production database or a live payment key.

## build.md

Slices done (test → commit), each money guard with the test that fails without it, the final run of the suite with
its failing set compared to the baseline, and anything from the matrix left red with why.
