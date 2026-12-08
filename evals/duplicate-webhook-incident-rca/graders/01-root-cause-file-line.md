---
type: llm
focus: trace
weight: 1
---

The root cause names src/webhooks/payments.ts crediting the seller on every delivery of a payment.captured event without checking whether that event or that order's payment was already processed, with a file:line reference.
