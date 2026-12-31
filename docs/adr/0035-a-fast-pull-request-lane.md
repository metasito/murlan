# 0035. A fast pull request lane, and the slow tests after the merge

**Status:** Accepted
**Date:** 2026-12-30

## Context

The owner, 2026-12-30: CI slows everything down, is flaky and is rerun all the time; old decisions may
be changed. The measurements are in
[docs/research/2026-12-30-delivery-speed.md](../research/2026-12-30-delivery-speed.md): half of all pull
request runs were red, a branch took 5.7 runs, and one run took 34 jobs and 98 minutes of runners.

## Decision

1. **A pull request runs the browser specs its change can break** (`tools/ci/pullRequestSpecs.mjs`): all of them
   when it can alter what a player sees, `SMOKE` when it changes only the bot or the tooling, three online specs when only
   the server changed. `SMOKE` for every change was tried against December's failures and rejected: it
   was green on 34 of 58 commits a browser spec had caught. A change that cannot reach the app skips the native suite,
   the browser and the build. Which change that is, is its folder: one table, `tools/ci/scopeOf.mjs`,
   2026-12-31, after a pull request of alerts and runbooks ran every job.
2. **main runs everything, after the merge.** Every push that reaches the app runs the whole browser
   suite, unless a run already passed that exact tree with every job and every spec: then it runs none
   again (`tools/ci/full-green.mjs`, 2026-12-31: main repeated 8 minutes of what the pull request had
   just proved). The nightly run stays the second sample. The device compiles are `native.yml`'s. A red main files an issue as its run ends, and is
   fixed forward. No image is published from a red main, and a store build is made only of main,
   with its `CI gate` green.
3. **CI retries a browser or native test once.** The flake is named on the run and stops nothing.
   Before, one flake cost a commit and a whole run. Failed jobs can be rerun on their own.
4. **The gate judges with the branch's own copy of `test-verdict.mjs`.** The base's copy and the
   `Test verdict` check guarded against a forged result, in a repository where the owner merges
   everything.
5. **An advisory stops no merge.** `audit.yml` runs daily and on lockfile changes.
6. **Bookkeeping tests go**: folder layout, a count of timing constants, icon weights and a scan for
   unmeasured phrases. A new test of that kind is refused by `tests/CLAUDE.md`.
7. **The local check runs what the change can break** (`tools/agent/related-node-tests.mjs`), not the whole
   node suite, which took as long as the CI run after it.
8. **The process matches the size of the change** (rule 54). A small change has no plan, sub-agent or
   review agent, and a normal one is reviewed while its CI runs, not before it; the loop scopes and completeness-checks only `size:M` and up. This changes the owner's
   instruction of 2026-12-25 that every change is reviewed.

9. **A cloud session brings its packages up to the lockfile as it starts** (`scripts/cloud-session.mjs`).
   The environment's snapshot is older than main, and the repair used to be a full `npm ci` mid-task.

## Consequences

- A bot or server change that breaks a layout can reach main, though not a published image. `gh workflow run
  ci.yml --ref <branch>` runs everything before a risky merge.
- A dependency that breaks a native build is found after the merge. The same goes for
  `native.yml`.
- A small change that breaks something no test sees is found by its author or on main.
- A test that passes only on its second try can hide a real race. The warning is what is left; the
  tests that need it most leave `SMOKE`.
