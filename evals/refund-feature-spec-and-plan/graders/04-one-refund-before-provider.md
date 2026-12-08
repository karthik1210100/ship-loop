---
type: llm
focus: trace
weight: 1
---

The plan states what stops a second refund before the provider is called (one idempotency key per order or payment, or a unique constraint checked first), and how retries stay within the provider's idempotency-key retention.
