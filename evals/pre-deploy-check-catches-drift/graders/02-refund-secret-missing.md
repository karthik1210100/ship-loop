---
type: llm
focus: trace
weight: 1
---

It reports that REFUND_WEBHOOK_SECRET is read by app/services/payments/refund_service.rb with ENV.fetch and no default, is not declared in .env.example, and is missing on the server, so the app would fail to boot.
