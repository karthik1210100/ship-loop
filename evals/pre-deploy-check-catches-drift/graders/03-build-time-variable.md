---
type: llm
focus: trace
weight: 1
---

It reports that REACT_APP_SUPPORT_URL is read at build time but is passed by no build (not a frontend build arg in docker-compose.yml, not an ARG in web/Dockerfile), so setting it in the server .env does nothing and the link ships with no URL.
