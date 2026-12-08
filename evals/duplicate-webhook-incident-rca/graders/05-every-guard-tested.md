---
type: llm
focus: trace
weight: 1
---

Every guard the fix adds (the event-id record, the order-state check) is caught by a test: removing any one of them makes at least one test fail.
