---
name: project-facts
description: >-
  Write, check or update docs/ship-loop/facts.md, the one file of project facts every other ship-loop skill and
  script reads: stack and test commands, environments and which branch deploys where, production hosts, live or
  sandbox money, the code that moves money, env sources, user and admin roles, smoke flows and known traps. Use it
  when setting up ship-loop or an AI agent on a repository, when another ship-loop skill finds no facts file, and
  whenever someone says "remember that main deploys to prod", "add this trap", "we moved the database", "this
  folder handles payouts", or an agent keeps rediscovering or guessing the same project facts.
license: MIT
metadata:
  version: 1.0.0
---

# Project facts

An agent forgets everything between sessions. Some facts it can rediscover cheaply (the test command); some it must
never guess (which host is production, which branch moves real money, which folder pays people). One file holds
both, in the repository, reviewed like code. The guard hook and the deploy gates read its yaml block; skills and
people read the prose under it.

| Reads | Writes | Next |
|---|---|---|
| the repository, its CI and deploy files, AGENTS.md / CLAUDE.md, the user | `docs/ship-loop/facts.md` | whichever stage the work is at |

`SKILL_DIR` below is the folder this SKILL.md is in.

## Write it

1. Draft from the repository. The script reads files and branch names and changes nothing:

   ```bash
   bun "$SKILL_DIR/scripts/detect.ts" --root .           # print a draft
   bun "$SKILL_DIR/scripts/detect.ts" --root . --write   # write it when no facts file exists; it never overwrites
   ```

2. Answer every `# CHECK` from evidence, in this order: deploy workflows, Jenkinsfile, compose files, AGENTS.md /
   CLAUDE.md and docs; then git history; then the user. Ask the user only what the repository cannot answer, in
   one message, as a table:

   | Fact | What I found | Question |
   |---|---|---|

3. These four are never guessed, because a wrong guess either blocks every command or lets a production write
   through: production hosts, which environments move live money, whether a push deploys, and the money paths.
4. Write traps one line each: what happens, why, the fix. Example: "Editing REACT_APP_* in the server .env changes
   nothing: they are baked in at docker build. Change the CI build arg and rebuild."
5. Check it. Exit 0 means the guard and the gates can trust it; 1 lists the gaps; 2 means the yaml does not parse:

   ```bash
   bun "$SKILL_DIR/scripts/detect.ts" --root . --check
   ```

## What goes in the yaml block

| Key | Holds | Read by |
|---|---|---|
| `environments[]` | `name`, `branch`, `hosts` (app, SSH and database), `money: live / sandbox / none`, `deploys_on_push` | guard (production is read-only, deploy pushes ask), gates, ship-release |
| `money_paths` | globs for code that creates, moves, refunds or pays out money | money-tests gate, test-matrix, diff-review |
| `test_paths`, `secret_files` | where tests live; files whose values are secret (defaults cover `.env*`, Rails credentials, keys) | gates, guard |
| `env_sources` | `example`, `compose`, `ci`, `code`: where config keys are declared and read | config gate |
| `migrations` | migration file globs (defaults cover Rails, plain SQL, Prisma) | drift gate |
| `roles` | `user` and `admin` role names | test-matrix, browser-qa, smoke tests |
| `paths` | where change folders, incidents and retros go | every stage |
| `stack`, `commands` | stack words, `test` and `dev` commands | every stage |

An environment named `prod`, `production` or `live`, or with `money: live`, is production. With no environments
written down, `main`, `master` and `production` are treated as production deploy branches.

## Keep it true

- Change it in the same commit that makes it wrong: a new environment, a moved host, a new money folder.
- Names and hosts only, never values. In a public repository, keep internal hostnames out and refer to production
  through variable names: the guard treats `$PROD_*` and `$*_PRODUCTION_*` variables as production.
- If the project already keeps these facts elsewhere (AGENTS.md, an ops doc), link to it from the prose and keep
  only the yaml block here, so there is one source per fact.
- When a ship-loop skill or a human gets something wrong because a fact was missing, add the fact or the trap.
