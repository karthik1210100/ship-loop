---
name: agent-guardrails
description: >-
  Install and explain guardrails that stop a coding agent from doing irreversible things: production databases are
  read-only, and a human says yes before the agent edits or prints secret and .env files, prints the environment,
  pushes to a deploy branch, force-pushes, changes a production server, wipes local data, or loosens its own
  guardrails. Ships a Claude Code PreToolUse hook driven by the project's facts file. Use it when someone wants safety
  mode, "don't let the agent touch prod", "protect secrets", "make it ask before deploying", "guard against
  destructive commands", sets an agent loose on a repository with live payments or shared databases, or after an
  agent did something it should not have.
license: MIT
metadata:
  version: 1.0.0
---

# Agent guardrails

Instructions in a prompt get skimmed. A hook runs on every tool call, whether or not the agent remembered the rule.
This one reads the project's facts (which hosts are production, which branches deploy) and answers in three ways:
nothing (the normal permission flow decides), **ask** (a human sees the command and the reason first), or **deny**
(the agent is told the safe path instead).

| Reads | Writes | Next |
|---|---|---|
| `docs/ship-loop/facts.md` | `tools/ship-loop/guard.ts` and `facts.ts` (vendored), a hook entry in `.claude/settings.json` | back to the work |

## What it stops

| Rule | Decision | Example | The safe path it suggests |
|---|---|---|---|
| A write to a production database, or anything not shown to be read-only (`rails runner`, `rails console`, a migration by hand) | deny | `psql -h <prod host> -c "update orders ..."` | read in a `BEGIN READ ONLY` transaction; change data through a reviewed migration or script a human runs |
| A write to a shared non-production database | ask | `psql -h <staging db> -c "delete ..."` | confirm it is meant |
| Changing a production server, or copying files to or from it | ask | `ssh <prod host> "docker compose restart web"` | read-only commands (`docker compose logs`, `git status`) pass |
| A push that deploys, a force-push, deleting remote branches | ask | `git push origin main` | the reason names the environment and whether money is live |
| Printing or editing secret and env files, printing the environment | ask | `cat .env`, `sed -i ... .env`, `printenv`, `docker compose config` | `cut -d= -f1 .env` lists key names and passes |
| Local wipes | ask | `rails db:reset`, `docker compose down -v`, `git reset --hard`, `git clean -fdx` | confirm |
| The agent editing its own guardrails | ask | an edit to `.claude/settings.json` or the guard script | a human reviews it |

Production is an environment named `prod`, `production` or `live`, or one with `money: live`. A command counts as
aimed at it when it names one of its hosts, sets `RAILS_ENV=production` (or `NODE_ENV`, `--env production`), or uses
a variable like `$PROD_DATABASE_URL`.

## Install

`SKILL_DIR` below is the folder this SKILL.md is in.

1. Write the facts first (project-facts): the hosts and branches drive every rule. Without a facts file, `main`,
   `master` and `production` still count as deploy branches, but no host counts as production.
2. Vendor the two scripts, so the hook works for everyone who clones the repository:

   ```bash
   mkdir -p tools/ship-loop
   cp "$SKILL_DIR/scripts/guard.ts" "$SKILL_DIR/scripts/facts.ts" tools/ship-loop/
   ```

3. Merge the hook from `assets/settings.json` into `.claude/settings.json`, next to any hooks already there. It
   runs `bun "$CLAUDE_PROJECT_DIR/tools/ship-loop/guard.ts"` for Bash, Edit, Write, MultiEdit and NotebookEdit.
4. Prove it works. These pipe sample tool calls into the hook and print its decision; nothing runs:

   ```bash
   echo '{"tool_name":"Bash","tool_input":{"command":"git push origin main"},"cwd":"."}' | bun tools/ship-loop/guard.ts
   echo '{"tool_name":"Bash","tool_input":{"command":"cat .env"},"cwd":"."}' | bun tools/ship-loop/guard.ts
   echo '{"tool_name":"Bash","tool_input":{"command":"bun test"},"cwd":"."}' | bun tools/ship-loop/guard.ts
   ```

   The first two print an `ask` decision; the third prints nothing.

## When the guard fires

Do not route around it: no splitting the command, no encoding it, no writing it to a script and running the
script. Tell the user what you were trying to do, why, and the safe path the reason names. The guard is right more
often than it is in the way; when it is in the way, fix the facts file, not the agent's behaviour.

## Limits, said plainly

The hook reads command text. It catches the common shapes and misses a command assembled at run time, a script file
whose contents it cannot see, or a host it was never told about. Treat it as a seatbelt, and keep the brakes too:

- a read-only database role for agent sessions on production (`default_transaction_read_only = on` for that role);
- branch protection on deploy branches, so a push needs a reviewed pull request whatever the agent does;
- secrets outside the repository, and production credentials never on a developer machine.

## Reading production safely

```bash
: "${PROD_RO_URL:?set PROD_RO_URL to a read-only connection string}"
psql "$PROD_RO_URL" -v ON_ERROR_STOP=1 <<'SQL'
BEGIN READ ONLY;
SELECT id, state, updated_at FROM orders WHERE id = 42;
ROLLBACK;
SQL
```
