# Project facts

```yaml
stack: [rails, rspec, sidekiq, pundit, react, typescript]
commands:
  test: [bundle exec rspec, cd web && yarn test]
  dev: [bundle exec rails s, cd web && yarn start]
environments:
  - name: production
    branch: main
    hosts: [app.makermart.example, db.makermart.example]
    money: live
    deploys_on_push: true
  - name: staging
    branch: staging
    hosts: [staging.makermart.example]
    money: sandbox
    deploys_on_push: true
money_paths: [app/services/payments/**]
env_sources:
  example: [.env.example]
  code: [app, config, web/src]
roles:
  user: [customer, seller]
  admin: [admin]
```

## Traps

- Errors go back as `{ errors: [ { field: "message" } ] }`: the web client's request() only understands that shape.
- Order status changes only through methods on Order (start_work!, ...), never a bare update of status.
