---
name: idea-to-spec
description: >-
  Turn a rough idea, ticket or request for a web app into a written spec before any code: the problem in a user's
  words, who it is for, acceptance scenarios that cover both what must happen and what must be refused, user-side and
  admin-side behaviour, money and personal-data rules, what is out of scope, and open questions with the default
  assumed for each. Use it when someone says "I want to add X", "spec this out", "write a ticket", "user story",
  "PRD", "requirements for", pitches a feature, or asks to build something whose behaviour is not pinned down yet,
  even if they never say "spec".
license: MIT
metadata:
  version: 1.0.0
---

# Idea to spec

Most bugs I have fixed were decided before the first line of code: nobody wrote down what should be refused. A spec
here is short and testable. Every rule comes as a pair, the allowed path and the refused path, so the tests and the
review have something to hold the code to.

| Reads | Writes | Next |
|---|---|---|
| the idea (chat, ticket, link), `docs/ship-loop/facts.md`, the code it would touch | `docs/ship-loop/changes/<yyyy-mm-dd>-<slug>/spec.md` (or `paths.changes` in the facts; or the project's own spec format, such as an OpenSpec proposal, when the facts or AGENTS.md say so) | plan-review |

## Steps

1. **Problem in one sentence**, as the user would say it: "As a client I want my money back when the designer never
   starts, without emailing support." If you cannot write it, that is the one question to ask first.
2. **Answer the forcing questions** from the repository and the conversation; ask the user only what is left, at
   most five, in one message:
   - Who hits this, and how often? What do they do today instead?
   - What does done look like on the screen, for the user and for the admin?
   - What must never happen? (double charge, someone else's data, a skipped approval)
   - Does money move, or personal data? Live or sandbox?
   - What is the smallest version worth shipping?
3. **Write acceptance scenarios in pairs**: Given / When / Then, the allowed path next to the refused path. Cover,
   where they apply: who (owner vs other user vs admin), what (valid vs invalid input), when (right state vs wrong
   state), how much (within vs over a limit), twice (the same request repeated or raced), and failure (the provider
   is down or slow).
4. **User side and admin side**: what each sees and can do, including what the admin sees when the user's action
   failed.
5. **Money and data rules** when either moves: amounts in minor units computed on the server, idempotency, who can
   trigger it, what is recorded for audit, which personal fields are stored and who may read them.
6. **Out of scope**: an explicit list, so review can call scope creep.
7. **Open questions**, each with the default you will assume if nobody answers, so work is not blocked waiting.
8. **Size check**: more than about five days of work, or more than three screens or services, means split it into
   slices that each ship on their own. Write the slices, then spec the first.

## spec.md

```markdown
# <Feature> — spec

Problem: <one sentence in the user's words>
For: <roles>  ·  Money: <live / sandbox / none>  ·  Personal data: <fields or none>

## Acceptance scenarios
| # | Rule | Allowed (Given / When / Then) | Refused (Given / When / Then) | Side |
|---|---|---|---|---|

## User side / admin side
| Step | User sees / does | Admin sees / does |
|---|---|---|

## Money and data rules
## Out of scope
## Open questions
| Question | Default if unanswered | Who can answer |
|---|---|---|
```

## Rules

- A refused path names its response: the status code (404 for someone else's record, so its existence is not
  leaked; 403 for a known record and the wrong role; 422 with the field; 409 for the wrong state) and the message.
- No implementation in the spec beyond what the user can observe. Tables, endpoints and libraries belong to
  plan-review.
- Do not stop for sign-off unless the facts or AGENTS.md say the project requires one (an "Approved by" line, say).
  A spec is not irreversible; the human checkpoint comes before anything that is.
- Hand off to plan-review. The open questions live in the spec only; the plan names the defaults it builds on.
- Tell the user in plain words what the spec decided and which open questions matter most. Skill names are for
  agents, not for the reply.
