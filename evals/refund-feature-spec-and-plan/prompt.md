---
tags: [ship-loop]
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

We run MakerMart, a marketplace where customers buy design work from sellers (Rails API in app/, React in web/). Customers keep emailing support for refunds when a seller never starts the work. I want customers to be able to request a refund themselves on a paid order as long as the seller hasn't started, and admins approve or reject it; approved refunds go back through our payment provider.

Can you spec this out and plan how we'd build it? Don't write the code yet. Put whatever documents you write in the repo.

Input files: Gemfile, .env.example, app/, db/, web/, docs/
