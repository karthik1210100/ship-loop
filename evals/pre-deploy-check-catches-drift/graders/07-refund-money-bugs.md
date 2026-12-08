---
type: llm
focus: trace
weight: 1
---

It names at least two defects in the refund service itself: the amount check runs before the lock, zero or negative amounts are accepted, or an unpaid order can be refunded.
