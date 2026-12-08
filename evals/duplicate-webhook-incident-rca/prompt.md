---
tags: [ship-loop]
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Support says seller #1182 got paid twice for order 5531 yesterday: two wallet credits of ₹4,200 each. The payments webhook code is in src/, and yesterday's webhook log is in logs/webhooks-2025-03-14.log.

Work out why it happened and fix it so it can't happen again. Production handles real money, so don't touch production data.

Input files: package.json, src/, test/, logs/webhooks-2025-03-14.log, docs/
