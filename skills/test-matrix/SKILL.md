---
name: test-matrix
description: >-
  Turn a spec and plan into a scenario matrix and failing tests before any implementation: every rule tested in both
  directions (what must happen and what must be refused), user side and admin side, edge and failure cases, with money
  code always tested first and shown red. For Rails (RSpec), React (Testing Library), Bun (bun test) and Playwright.
  Use it when someone asks for test cases, a test plan, QA scenarios, acceptance tests, "what should I test", or is
  about to implement a feature or fix a bug, and always when money, permissions or state transitions are involved.
license: MIT
metadata:
  version: 1.0.0
---

# Test matrix

The matrix is the spec in a form a machine can check. Every rule gets at least two rows, the allowed direction and
the refused direction, because a test that only proves the happy path proves nothing about the bug I will be paged
for. Then the tests are written and run before the code, and they fail for the right reason.

| Reads | Writes | Next |
|---|---|---|
| `spec.md`, `plan.md`, `docs/ship-loop/facts.md` | `tests.md` in the change folder, and failing test files in the project's test folders | red-green-build |

## The matrix

| # | Rule | Direction | Side | Level | Given | When | Then | Test |
|---|---|---|---|---|---|---|---|---|
| 1 | Customer refunds a paid order | allow | user | request | paid order, its owner | POST refund | 201, refund pending, refundable amount reduced | `spec/requests/refunds_spec.rb` "refunds the paid amount" |
| 2 | ...more than was paid | refuse | user | request | paid 500 | POST refund 600 | 422 on amount, nothing moves | "refuses more than was paid" |

- **Direction**: allow or refuse. Each rule has at least one of each.
- **Side**: user, admin, or system (jobs, webhooks).
- **Level**: the lowest level that proves it. Rules in unit tests of the model or service; authorization and the API
  contract in request tests; one end-to-end test per critical user flow and per critical admin flow.

## Refused rows worth writing for most rules

| Case | Expect |
|---|---|
| another user's record | 404, nothing changes |
| the wrong role | 403 |
| invalid input | 422 naming the field |
| the wrong state | 409, state unchanged |
| the same request twice, or two at once | one effect |
| the provider fails or times out | nothing half-done; the user sees pending; a retry is safe |
| an expired session | 401, no partial write |

## Money code

Tests first, always, committed before the code: the deploy-gates money-tests check reads the commit order. Assert
exact amounts in minor units, the idempotency (same key twice, one effect), the lock (two concurrent requests, one
wins), and every refused path. Stub the provider at its HTTP boundary (WebMock, msw, a fake server); never hit a
live provider from a test.

## Stack recipes

`references/stack-recipes.md` has worked examples for each stack: RSpec request specs with FactoryBot, WebMock and
`travel_to`; React Testing Library with msw; `bun test` with a real `Bun.serve` on port 0; Playwright with test
accounts per role. For a new Bun + React app, the web-app-engineering skill sets up the harness.

## Red first

1. Write the tests from the matrix.
2. Run them. Each must fail, and for the reason you expect: missing route, missing method, wrong status. Paste the
   failing lines into `tests.md`.
3. A test that passes before the code exists is testing nothing: fix it until it fails.
4. Record the suite's failing set before your change (with a fixed seed) so the build can show it added no new
   failures. On a suite that is already red, compare the set of failing tests, never the count.

## tests.md

The matrix, the red run (command and the failing lines), the baseline failing set and its seed, and any rule from
the spec you could not test, with why.
