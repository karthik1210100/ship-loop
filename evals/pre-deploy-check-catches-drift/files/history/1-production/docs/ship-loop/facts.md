# Project facts

```yaml
stack: [rails, rspec, sidekiq, react, docker]
commands:
  test: [bundle exec rspec]
environments:
  - name: production
    branch: main
    hosts: [app.makermart.example, db.makermart.example]
    money: live
    deploys_on_push: true
money_paths: [app/services/payments/**]
env_sources:
  example: [.env.example]
  compose: [docker-compose.yml]
  ci: [Jenkinsfile]
  code: [app, config, web/src]
roles:
  user: [customer, seller]
  admin: [admin]
```

## Smoke tests after deploy

| Side | Flow | Test account | Expected |
|---|---|---|---|
| user (customer) | open My orders, open one order | smoke-customer@makermart.example | list and order page load, no console errors |
| admin | open Admin → Refunds queue | smoke-admin@makermart.example | queue loads, counts match the database |

## Traps

- A push to main deploys to production and runs db:migrate there.
- REACT_APP_* are baked in when compose builds the frontend on the server: only keys listed under the frontend's
  build args in docker-compose.yml (and declared ARG in web/Dockerfile) reach the bundle.
