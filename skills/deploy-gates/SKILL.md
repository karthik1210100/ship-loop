---
name: deploy-gates
description: >-
  Decide whether a web app is safe to deploy, before and after. Before: config consistency across the example env
  file, compose, Dockerfiles and CI build arguments; drift between the server and the repository (deployed commit,
  files edited on the server, env keys, migrations); test-first evidence for money code; destructive migrations that
  need a human yes. After: user-side and admin-side smoke tests on the deployed app. Use it before any push or merge to
  a deploy branch, and when someone asks "is it safe to deploy", "pre-deploy checklist", "check the server", "why does
  prod differ from staging", "smoke test the deploy", or a deploy has just finished.
license: MIT
metadata:
  version: 1.0.0
---

# Deploy gates

Most bad deploys I have seen were not bad code. They were a key missing on the server, a hotfix someone made on the
box and the deploy overwrote, a migration that dropped a column the old code still read, or a front-end variable set
on the server when it is baked in at build time. These gates check those mechanically and give one verdict.

| Reads | Writes | Next |
|---|---|---|
| the repository, `docs/ship-loop/facts.md`, a server snapshot collected read-only | `gates.md` in the change folder (none yet: `docs/ship-loop/changes/<yyyy-mm-dd>-<slug>/`, today's date): the verdict, the findings, the smoke results | ship-release (before), weekly-retro or incident-rca (after) |

Verdicts: **READY** (exit 0), **NEEDS-YES** (exit 3: something irreversible needs a human's yes), **BLOCKED**
(exit 1). Exit 2 is a usage or setup problem. `SKILL_DIR` below is the folder this SKILL.md is in.

## Before the deploy

```bash
bun "$SKILL_DIR/scripts/gates.ts" config --root .
bun "$SKILL_DIR/scripts/gates.ts" money-tests --root . --base origin/main
```

`config` finds keys the code reads that nothing declares, compose variables with no value on a fresh server,
build-time front-end keys that CI never passes as build arguments, keys nothing reads, and real-looking secrets in
the example file. `money-tests` fails when money code (the facts' `money_paths`) changed with no test, or before
any test in the branch's history. `--base` is what production runs now: the remote deploy branch before the push
(`origin/main` above), or, when you are pushing the deploy branch itself and no remote copy is current, the
snapshot's `sha` or the tag production runs.

Then the server. Collect a snapshot with the read-only script and compare it with what is about to ship:

```bash
: "${DEPLOY_HOST:?set DEPLOY_HOST}" "${APP_DIR:?set APP_DIR to the app folder on the server}"
mkdir -p tmp
ssh "$DEPLOY_HOST" "APP_DIR=$APP_DIR bash -s" < "$SKILL_DIR/scripts/collect-snapshot.sh" > tmp/snapshot.txt
bun "$SKILL_DIR/scripts/gates.ts" drift --root . --snapshot tmp/snapshot.txt --expect HEAD
```

`--expect` is the commit about to ship (`HEAD` of the branch you are pushing), not the remote branch, which still
holds what production runs. The script prints the deployed commit, files edited on the server, env key names (never values) and, when
`MIGRATIONS_CMD` is set, applied migration versions (its header comment has a read-only example). It runs on a
production server, so show the user the script before the first run. `drift` reports
commits the deploy adds, server edits the deploy would overwrite, keys missing on the server, migrations pending,
destructive pending migrations (NEEDS-YES), and migrations on the server that the repository does not have.

## The yes

NEEDS-YES lists exactly what needs a human, one line each: the destructive migration and what it drops, the live
money path, the server env change and the recreate it needs. Ask in one message and wait. A yes covers those items
for this deploy only.

## After the deploy: smoke tests

1. The app answers: health endpoint, and the version or commit it serves matches what shipped.
2. The user-side and admin-side flows from the facts' smoke table, against the deployed URL, with test accounts. In
   production only read-only flows, unless the facts list a safe write flow; never a real payment unless the user
   asks for that one.
3. Ten minutes of logs and jobs: new errors, a growing job queue, failed webhooks.

| Side | Flow | Result | Evidence |
|---|---|---|---|

A failed smoke test: stop, report, and propose the rollback. A rollback is a deploy, so it needs the same yes.

## Traps these gates exist for

- Server env edits need the container recreated (`docker compose up -d --force-recreate <service>` on the server, run
  by a human); a restart keeps the old environment.
- Build-time front-end variables are baked in at `docker build`: changing them on the server does nothing.
- A fresh database is loaded from the schema file, not by replaying every migration, if the migration history no
  longer runs from scratch.
- A key with a default in code (`ENV.fetch("X", 2)`) and missing on the server runs production on the default.

`gates.md`: the three commands and their verdicts, the findings tables, what got a yes and from whom, the smoke
table.
