# Threat model checklist for a web-app change

Go through it per entry point (endpoint, job, webhook, admin action). Every row that applies becomes a row in the
plan's threat table and a pair of tests: the attack refused, the legitimate call still working.

## Contents

- Authorization
- Input and injection
- Money
- Webhooks and jobs
- Secrets and configuration
- Personal data
- Abuse and availability

## Authorization

| Check | Rails | React / Bun |
|---|---|---|
| Every record id from the client is looked up through the caller | `current_user.orders.find(params[:id])` raises RecordNotFound → 404 | `WHERE id = $1 AND owner_id = $2`; 404 when no row |
| Role checks live on the server, per action | Pundit or CanCanCan policy per action; `verify_authorized` after action | middleware per route; never trust a role sent by the client |
| Nested resources check the parent too | `current_user.projects.find(pid).milestones.find(id)` | join through the parent in the same query |
| Admin endpoints are separate and audited | `Admin::` namespace with its own base controller | separate router; log actor, action, target |
| Mass assignment | `params.require(:x).permit(...)`, never `permit!` | pick fields explicitly; no spreading the body into the model |

Both directions: the owner gets the record; another user gets 404 (not 403, which confirms the record exists).

## Input and injection

- SQL: bound parameters only. `where("name = ?", q)`, never `where("name = '#{q}'")`; `sql\`... ${q}\`` tagged
  templates in Bun, never string concatenation. Dynamic column or sort names come from an allow-list.
- HTML: React escapes by default; `dangerouslySetInnerHTML` and Rails `html_safe` / `raw` need a sanitizer and a
  reason.
- URLs fetched by the server (webhooks, image imports): allow-list hosts, block private address ranges, set a short
  timeout. Otherwise it is server-side request forgery.
- Files: check type by content, cap size, store outside the web root with random names, scan if users share them.
- Redirects after login: only to relative paths or an allow-list.

## Money

- Amounts are computed on the server from stored prices, never accepted from the client.
- Integers in minor units (paise, cents); currency stored next to every amount.
- Every charge, refund and payout carries an idempotency key; a retried request creates nothing new.
- Balance changes happen in a transaction with a row lock (`with_lock`, `SELECT ... FOR UPDATE`).
- State changes go through one transition function with the allowed transitions listed; no direct status writes.
- Payout and refund workers do not retry blindly: a retry after a timeout can pay twice. Check the provider's status
  for that idempotency key first.
- The refused paths: over the funded amount, the wrong state, twice at once, by the wrong user.

## Webhooks and jobs

- Verify the signature over the raw body before parsing; reject old timestamps.
- Store the provider's event id and ignore a repeat (unique index, not a read-then-write check).
- Return 2xx only after the event is recorded; do the work in a job.
- Jobs are idempotent: running one twice leaves the same state as running it once.

## Secrets and configuration

- Secrets live in the server environment or a secrets manager, never in the repository, never in front-end build
  variables.
- Every new key goes in the example env file with a placeholder, and into compose or CI where the deploy reads it
  (the deploy-gates config check finds the gaps).
- Logs and error reports filter tokens, passwords, card data and personal fields.

## Personal data

- List the personal fields the change stores, why, who reads them, and how long they are kept.
- Admin views show only what the admin task needs; exports are logged.
- One module owns writes to each personal-data table.

## Abuse and availability

- Rate limits on login, OTP, password reset, money endpoints and anything that sends email or SMS.
- Pagination with a maximum page size on every list endpoint.
- Timeouts on every outbound call; the user sees "pending", not a spinner forever.
