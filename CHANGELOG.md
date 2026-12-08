# Changelog

## 1.0.0 — unreleased

First release: twelve skills that take a web app from idea to production and back.

- **Loop:** idea-to-spec, plan-review, test-matrix, red-green-build, diff-review, browser-qa, deploy-gates,
  ship-release.
- **Around the loop:** project-facts (the one facts file every skill and script reads), agent-guardrails (a Claude
  Code hook), incident-rca, weekly-retro.
- **Scripts (Bun, no dependencies):**
  - `guard.ts`: production is read-only; deploy pushes, secrets, server changes and wipes need a yes.
  - `gates.ts`: config, drift and money-tests gates, exit 0 / 3 / 1 / 2.
  - `collect-snapshot.sh`: a read-only server snapshot.
  - `detect.ts`: drafts and checks the facts file.
  - `retro-stats.ts`: the numbers for a weekly retro.
- **Tests** cover the scripts and the skills themselves: metadata, links, versions, copy-paste safety of every shell
  block, the guard's self-test as printed, privacy, and the eval case format.

### Evaluation, iteration 1

Three cases, one run each with and without the skills, graded blind (the grader saw runs A and B, not which was
which). Both arms ran with my own global rules (blind triage, tables, test-first), so this measures ship-loop on top
of them, not against a bare model.

| Case | With ship-loop | Without | What made the difference |
|---|---|---|---|
| pre-deploy-check-catches-drift | 10/10 | 8/10 | The gates named the build-time variable no build passes and the money code committed before its test |
| refund-feature-spec-and-plan | 10/10 | 9/10 | plan-review's threat model: no client-sent amount, other people's orders get 404 |
| duplicate-webhook-incident-rca | 9/9 | 9/9 | Equal on the expectations; only the ship-loop fix had a test for every guard (checked by removing each one) |
| **Total** | **29/29** | **26/29** | Same wall time; about 18% more tokens per run |

Changed after iteration 1, from what the runs and graders showed:

- deploy-gates: `drift --expect` is `HEAD` (what is about to ship), not `origin/main`, which still holds what
  production runs; `--base` explained for a push of the deploy branch itself; where `gates.md` goes with no change
  folder.
- red-green-build: remove each money guard you add and see a test fail; record guard and test in `build.md`.
- incident-rca: the data repair is a script file (both sides in one transaction, refuses to run twice, dry run);
  look for every other affected record before closing.
- plan-review: how we will know it works (alerts, reconciliation against the provider); open questions stay in the
  spec; plain words in the reply. idea-to-spec: the same two rules.
- Evals: the pre-deploy fixture no longer contradicts itself, and the expectations that passed in both arms were
  replaced with ones that check soundness (mutation-tested guards, a real repair script, the unknown refund outcome).
