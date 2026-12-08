# Payment provider: webhook delivery (notes copied from their docs)

- Each event has a unique `id`. Every delivery attempt of the same event carries the same `id`.
- Your endpoint must answer with a 2xx status within 30 seconds. Otherwise the attempt counts as failed.
- Failed attempts are retried: after 30 seconds, then 5 minutes, then 1 hour, up to 8 attempts.
- The attempt number is sent in the `X-Delivery-Attempt` header.
