---
name: diff-review
description: >-
  Review a web-app diff, branch or pull request before it merges, in a fixed order: scope against the spec,
  both-direction test coverage, authorization and injection holes, money safety, migrations, config and env keys,
  API contract, and only then readability, with every finding tied to file:line and a merge verdict. Use it when
  someone says "review my changes", "check this PR", "look over the diff", "is this ready to merge", "review the
  agent's pull request", or when red-green-build finishes.
license: MIT
metadata:
  version: 1.0.0
---

# Diff review

A review finds what the tests could not: the rule nobody tested, the id nobody scoped, the env key nobody added to
the server. It reads the diff against the spec, in a fixed order, so the expensive problems come first and style
comes last.

| Reads | Writes | Next |
|---|---|---|
| `git diff <base>...HEAD` (or the PR), `spec.md`, `plan.md`, `tests.md` when they exist, `docs/ship-loop/facts.md` | `review.md` in the change folder (post it to the PR only when asked) | browser-qa |

## Passes, in order

1. **Scope.** Does the diff do what the spec says, and only that? Unrelated changes go to their own change.
2. **Tests, both directions.** Each spec rule has an allowed test and a refused test. Check that a new test fails
   without the change: run it on the base in a separate worktree, or read it and say why it would.
3. **Authorization.** Every id from the client is scoped to the caller. New endpoints and admin actions have a
   policy. Parameters are permitted explicitly.
4. **Injection and input.** Bound SQL; no `html_safe` or `dangerouslySetInnerHTML` on user input; server-side URL
   fetches allow-listed; uploads checked.
5. **Money.** Amounts computed on the server in minor units; idempotency keys; a lock around balance changes; tests
   committed before or with the money code; no change to retry, lock or pending-time settings without a stated
   reason. With deploy-gates installed: `bun "$GATES" money-tests --base origin/main`, where `GATES` is the path to
   `gates.ts` in the deploy-gates skill.
6. **Data.** Migrations reversible; additive before destructive; backfills batched; big-table indexes built
   concurrently.
7. **Config.** New env keys are in the example env file and in compose or CI; build-time front-end keys are passed
   as build arguments (`gates.ts config` finds the gaps). No secret values in the diff.
8. **Contract.** Response and error shapes unchanged unless the spec changes them, and then the client changes in
   the same diff.
9. **Readability**, last: names, dead code, duplication worth removing now.

## Evidence

Every finding quotes or points at the code (file:line). A suspicion you cannot confirm either gets checked (read the
caller, run the test) or is dropped. Ten verified findings beat thirty guesses.

## review.md

Verdict: **MERGE**, **FIX FIRST** or **RETHINK**, with one line on why.

| # | Severity | File:line | Problem | Why it matters | Fix |
|---|---|---|---|---|---|

Severity: **blocker** (wrong behaviour, a security or money hole, a missing refused-path test), **should** (fix in
this change unless there is a reason), **nit**. Then the passes that found nothing, named, so the reader knows they
ran.

## Reviewing an AI agent's pull request

Same passes, plus: a test edited in the same diff as the code it tests (did the test get weaker?); a config, CI or
guardrail file changed in passing; files the task never mentioned. Ask why for each.
