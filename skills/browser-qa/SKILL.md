---
name: browser-qa
description: >-
  Test a running web app in a real browser the way a user and an admin would: walk every scenario from the spec and
  test matrix, try the refused paths on purpose, watch console and network errors, check mobile width, and fix what
  breaks with a failing regression test first. Use it when someone says "QA this", "test the site", "does it work",
  "click through it", "find bugs", "check the staging or preview deploy", or after a change is built and reviewed.
  Runs on localhost, preview or staging; production only read-only.
license: MIT
metadata:
  version: 1.0.0
---

# Browser QA

Tests check what someone thought of. A browser session finds the rest: the button that double-submits, the admin
list that never shows the new state, the error page with a stack trace. QA here is scripted from the spec, done from
both sides (user and admin), and every bug it fixes leaves a test behind.

| Reads | Writes | Next |
|---|---|---|
| `spec.md`, `tests.md`, `docs/ship-loop/facts.md` (dev command, roles, smoke flows), the running app | `qa.md` in the change folder, a failing-then-passing test for every bug fixed | ship-release |

## Where and as whom

- **Localhost, preview or staging.** Start the app with the facts' `dev` command, or use the URL given.
- **Production is read-only:** browse and read, no forms that create or change data, never a real payment. A
  specific write flow in production needs the user's yes for that flow; anything touching live money needs it every
  time.
- **Test accounts** from the project's seeds or fixtures, one per role. Never a real user's login.

## Walk it

For each scenario in the matrix, user side first, then admin side:

1. Do the allowed path and check what each side sees afterwards.
2. Try the refused path on purpose: another user's id in the URL, the wrong role, invalid input, the wrong state.
3. Try what users really do: double-click submit, back button after paying, refresh mid-flow, two tabs, an expired
   session, a slow network (browser throttling).
4. Watch the console (errors, React warnings) and the network panel (4xx and 5xx, slow calls, secrets or personal
   data in responses that the screen does not need).
5. Check at a phone width and with the keyboard only (focus visible, every action reachable).

Tools: Playwright for anything worth repeating (it becomes an end-to-end test); a driven browser (Claude in Chrome,
or another browser tool) for exploring. Keep screenshots of failures under the change folder.

## A bug

1. Write it down: steps, expected, actual, evidence (screenshot, failing request, console line).
2. Reproduce it in a failing test at the lowest level that shows it.
3. Fix it, run the test, then walk the scenario again in the browser.
4. Out of scope for this change? Log it in `qa.md` with its steps, and leave the code alone.

## qa.md

| Scenario | Side | Direction | Result | Evidence |
|---|---|---|---|---|

| Bug | Steps | Expected | Actual | Fixed in | Test |
|---|---|---|---|---|---|

Close with what was not covered (a browser, a role, a flow) and why.
