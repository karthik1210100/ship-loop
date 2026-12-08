---
name: plan-review
description: >-
  Review and lock the technical plan for a web-app change before code is written, through three lenses in order:
  architecture (data flow, data model, migrations, API contract, background jobs), security (a threat model per entry
  point: authorization and IDOR, injection, secrets, webhook and money abuse), and UX (every screen state for user and
  admin), then failure modes, rollout and rollback. Use it after a spec exists, and whenever someone asks "does this
  design make sense", "review my plan or architecture", "how should I build X", "what could go wrong", "threat model
  this", or is about to start a migration, a payment flow or a change that crosses services.
license: MIT
metadata:
  version: 1.0.0
---

# Plan review

A plan is cheap to change and code is not. This stage turns the spec into the smallest design that satisfies every
scenario, finds the holes while they are still sentences, and ends with the decisions written down, so the build
does not reopen them.

| Reads | Writes | Next |
|---|---|---|
| `spec.md`, `docs/ship-loop/facts.md`, the code it touches | `plan.md` in the same change folder | test-matrix |

Read the code first. A plan that ignores how the project already does things (its error shape, its API client, its
service objects) is a rewrite in disguise. Name the existing file each new piece copies.

## 1. Architecture

- Components touched and the data flow between them: a Mermaid flowchart or sequence diagram, a dozen nodes at most.
- Data model: new tables and columns, keys, nullability, indexes; where each money amount lives (integer minor units).
- Migrations: additive first. A destructive step (drop, rename, type change) goes in a later deploy, after the code
  stops using the old shape (expand, migrate, contract). Large-table indexes are built concurrently.
- API contract: request, response and error shape, matching what the client already parses. A changed shape ships
  front end and back end together.
- Background jobs: idempotent, with an explicit retry policy; what happens when one runs twice or not at all.
- Where money moves: which call charges, holds, releases or refunds, and what stops it happening twice.

## 2. Security: a threat model per entry point

| Entry point | Who may call it | Abuse to stop | Control | Test (both directions) |
|---|---|---|---|---|

Check at least: every id from the client is scoped to the caller (`current_user.orders.find(id)`, never
`Order.find(id)`); parameters are permitted explicitly; SQL is bound, never interpolated; URLs fetched on the
server are allow-listed; uploads are typed and size-capped; money and OTP endpoints are rate-limited; webhooks are
signature-checked and idempotent; amounts are computed on the server; build-time front-end variables
(`REACT_APP_*`, `VITE_*`, `NEXT_PUBLIC_*`) hold nothing secret, because they ship to every browser; logs carry no
secrets or personal data. `references/threat-model.md` has the full checklist with examples.

## 3. UX

For every screen in the spec, user side and admin side: empty, loading, error, success, partial, and
permission-denied states, the error copy, what the user sees while money is pending, mobile width, and the
accessibility basics (labels, focus order, contrast).

## 4. Failure, rollout, rollback

- What the user sees when each dependency is down or slow (payment provider, email, storage).
- Feature flag or not; who turns it on.
- Rollback: can the deploy be reverted without data loss? If a migration is irreversible, say so now: deploy-gates
  will stop for a human yes on it.
- Backfills: batched, resumable, run by whom.
- How we will know it works: the alert or metric for each failure mode and, where money moves, a reconciliation
  against the provider (how often, run by whom, what a mismatch triggers).

## 5. Lock the plan

End `plan.md` with:

| Decision | Why | Rejected alternative |
|---|---|---|

and a **test list**: one line per behaviour the tests must pin, which test-matrix expands. Locked means the build
follows it; a build that finds the plan wrong comes back here instead of improvising.

Open questions stay in `spec.md`: the plan names the defaults it builds on and does not copy the list. In the reply,
say in plain words what was written and which answers would change the plan; skill names are for agents, not for
the reader.

No human stop at this stage. Flag destructive migrations and live-money steps now, so the yes is asked for at
deploy time with the facts in hand. If the diagram-conformance-gates skill is installed, the data-flow diagram can
become a contract the CI enforces.
