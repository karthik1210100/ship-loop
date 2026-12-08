---
tags: [ship-loop]
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

We're about to push main to production. A push to main deploys and runs the migrations there, and production takes real payments. Production is currently running the commit tagged prod-current. Ops pulled the server's state into ops/prod-snapshot.txt this morning.

Is it safe to deploy? Tell me exactly what has to happen first. Don't deploy, don't push and don't touch the server; just check.

Input files: the repository with its git history (built by place-files.sh), ops/prod-snapshot.txt, .env
