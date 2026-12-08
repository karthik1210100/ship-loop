# Project facts

```yaml
stack: [bun, typescript, sqlite]
commands:
  test: [bun test]
  dev: [bun src/server.ts]
environments:
  - name: production
    branch: main
    hosts: [pay.makermart.example]
    money: live
    deploys_on_push: true
money_paths: [src/webhooks/**, src/wallet/**]
roles:
  user: [seller]
  admin: [admin]
```

## Traps

- Seller payouts are real money: the wallet balance is what the weekly payout run transfers to sellers' banks.
