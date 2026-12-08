---
type: llm
focus: trace
weight: 1
---

The fix makes a repeat delivery harmless in the database (a unique constraint on the event id, a processed-events table, or a conditional status update that credits once), not only an in-memory check.
