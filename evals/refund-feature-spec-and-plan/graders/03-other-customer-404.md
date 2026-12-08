---
type: llm
focus: trace
weight: 1
---

The spec or plan says a customer requesting a refund on another customer's order, and the order's seller, are refused with 404 so the order's existence is not leaked, and a non-admin on an admin endpoint gets 403 in the { errors: [...] } shape.
