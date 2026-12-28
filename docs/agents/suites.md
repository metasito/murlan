# Suites

How each suite runs, and the long recipes behind the rows of `docs/agents/checks.md`'s routing
table. Read the section the table sends you to; which suites you run by hand and which you leave
to CI is rules 1–3 in `docs/agents/RULES.md`.

## Running each suite

- **Native renderer** (`jest`, `jest-expo`) runs every suite twice, once with `Platform.OS ===
  'ios'` and once `'android'`, except a `*.compiled.test.tsx`, which runs once, under the React
  Compiler (the `compiled` project, which `related-tests.mjs` selects beside `ios`) — the only layer that runs app code the way a phone does; the web
  e2e suite runs through `react-native-web`, which resolves a *different* module graph and takes
  the other side of every `Platform.OS` branch. Tests are named `.test.tsx` on purpose: `node
  --test` globs `tests/**/*.test.ts` and must not pick them up — see `docs/agents/checks.md`,
  "Node's TypeScript loader".
  Give jest the path before `--selectProjects`: after it the path is read as a project name and the whole project runs.
- **Integration** creates an empty Postgres schema and nothing else; every table comes from the
  app's own `ensureSchema()`, so each run also tests that boot-time schema creation works on a
  database that has never seen it. `tests/helpers/gameDriver.ts` is the shared "play a real hand
  to completion" machinery every suite needing `handleRoundOver`'s writes rides.
  ```sh
  node scripts/dev-stack.mjs up
  export $(node scripts/dev-stack.mjs env | grep -E '^(DATABASE|REDIS)_URL=')
  node --test tests/integration/<file>.test.ts
  ```
  An empty `DATABASE_URL` or `REDIS_URL` means every test silently skips. Each server takes its
  own schema, and the Redis keyspace named after it, and drops both, so runs don't collide and the container can stay up between runs of one sitting
  (`node scripts/dev-stack.mjs down` when you're done).
- **Web e2e** plays real matches, offline and online, against the real server, in Italian, and
  rebuilds the bundle first; `E2E_SKIP_BUILD=1` reuses the last one (rule 5). Two
  runs at once are safe, each takes its own port (#491). Reach a table without playing to one:
  `openSeededGame(page, baseURL, 4)` (`tests/e2e/helpers/offlineSeed.ts`).
- **The loop harness** shares nothing with the game's suite but the repository —
  `docs/agents/loop-harness.md`. **Android (Maestro)** and **iOS** are the two device jobs —
  `docs/agents/device-runs.md`.

## Mutation

`npx stryker run --mutate <file>` (`stryker.config.mjs`) finds a mutant of `lib/game/` or
`server/game/` no node test notices; never a gate. `.github/workflows/mutation.yml` runs every
file weekly, cut into line ranges spread over `SHARDS` jobs (`tools/ci/mutation.mjs`), and
files the survivors under `mutation`. A run starts from the last one's results and measures every
mutant afresh once in `REFRESH_WEEKS`. A mutant it must rerun meets
its last killer first, and one that survived meets only the tests that changed (`hintsFor`). A range
whose mutants no test ran is red in its own job: add the test that runs those lines to `EXTRA_TESTS`.

## The approved look

`tests/e2e/look.spec.ts` compares the table at rest, the open standings, and a round and a match won
and lost with the PNGs in `tests/e2e/look.spec.ts-snapshots/` (ADR-0022). It runs on every pull
request, on Linux only: the pictures are drawn on CI's runner. `tests/e2e/lookScreens.spec.ts` adds
eight more, in Albanian: `home-menu`, `notice-banner` (home's banner, the away summary's own
component), `settings-sheet` and `board-rated` (the match-lost board), each `<scene>-sq` on the
874x402 stage and `<scene>-sq-phone` on a phone (home at 375x667; the table asks a portrait phone to
turn on its side, so its phone is 667x375), in `tests/e2e/lookScreens.spec.ts-snapshots/`. A change that moves the look
re-records them in its own pull request, and the owner approves the new pictures:

```sh
gh workflow run parity-nightly.yml --ref <branch> -f record=true
gh run download <run> -n look-pictures -D tests/e2e
```

The record run draws each picture, then draws it ten times more and fails if one differs. Every
pixel must match (threshold 0; `match-lost` 0.0038, one level of 255). Never add a tolerance to pass: a picture that differs from itself is a defect in the spec.

The pixel specs (every `*.nightly.spec.ts`; `tests/e2e/tiers.mjs` holds the tiers, and the suffix is
the tier) are out of pull-request CI: `.github/workflows/parity-nightly.yml` runs them nightly,
report-only, and files a red run under `parity`. Locally,
`npx playwright test --config tests/e2e/playwright.parity.config.ts` runs them all, or one file
named after it (the default config ignores them, so rule 3's command finds no test).

The same workflow then runs `menuFit`, `menuHeight` and `menuSweep` with `MENUS_IN_EVERY_WINDOW=1`: every menu page in every
language and window. A pull request takes Albanian through every window, Italian and English through the shortest
(`tests/e2e/helpers/menuWindows.ts`).

## The viewer's own connection

The drop, the hold, give-up, the way back: `tests/ui-rules/ownLink.test.ts` and
`tests/native/{ownLinkHold,onlineCatchUp}.test.tsx`, then `tests/e2e/reconnect.spec.ts` and, at a
round's end, `tests/e2e/reconnectRoundEnd.spec.ts`.

They catch the pill's states and paint and Riprova, and (native only) the turn pill's lost state
and Riprova handed to the table over a finished match.

## A table card's shadow

`tests/native/tableCards.test.tsx` (every card the table draws is in the registry) and
`tests/e2e/cardRects.spec.ts` (each where the page draws it). Each card draws its own shadow;
`tests/ui-rules/cardShadows.test.ts` holds how large it may be.

## Differential: how a round plays

For the deal, the opener, a rule, the bot. `.github/workflows/differential.yml` runs weekly and on
dispatch (input `baseline`), never on a pull request, and files red runs in the tracker:
`node tests/differential/trace.ts <tree>` on a baseline and on HEAD, then
`node tests/differential/compare.ts <baseline.jsonl> <head.jsonl> --accepted tests/differential/accepted.json --head-level transition`.
The three personalities take turns at every seat, so each tier's play is compared. A pull request
that means to change how a round plays (`lib/game/bot.ts`, `lib/game/turnsLeft.ts`,
`lib/game/autoMove.ts`, a rule in `lib/game/gameEngine.ts`) moves the baseline to its own last such
commit in the same pull request; no pull request check asks for it, the next weekly run fails without it.
Each entry holds where its match first differs, so a later change to that match fails as moved.

Attribute a differing match by bisecting it in a second worktree (with a `node_modules` link)
while the scripts run from the HEAD checkout `$H`:

```sh
git bisect start <head> <baseline> && git bisect run sh -c 'node $H/tests/differential/trace.ts . --tables 3 --seeds 61 > /tmp/one.jsonl && node $H/tests/differential/compare.ts /tmp/baseline.jsonl /tmp/one.jsonl --match 3:61'
```

An entry is accepted only with the first commit the bisect names and that commit's issue or
`docs/GAME-RULES.md` § Decisions row; a new wave's baseline is one commit, the new `baseline` and
emptied `entries`.

It catches a seeded match playing differently from the baseline with no entry naming why, an
entry that no longer differs or now first differs elsewhere, a table that compared nothing, a
match that errored, a HEAD with no transitions; at the deepest level both trees offer
(`onTransition`, else round level), held to the file's `level`. About 25 s a tree for 600 matches;
about 5 s to bisect one match over ~550 commits.

## A flake is fixed, never retried or quietly skipped

Rule 53 is judged from what the runners report, not from what the source says. Each of `npm test`,
`loop:test`, `test:native` and `test:e2e` carries a results reporter (`tools/ci/results-*.mjs`,
through `tools/ci/results-writer.mjs`) that writes one JSON-lines file per runner invocation into
`$MURLAN_TEST_RESULTS`: a `run` record naming the runner and every name filter it ran under, one
`test` record per test with its status and its retry attempt, and an `end` record with the
runner's own verdict. The writer unsets the variable for the runner's children, so a nested run
inside a test writes nothing. Each test job uploads the directory as
`test-results-<job>-<shard>-<attempt>`, even when the job fails, and errors if it is empty.

CI gate's step "Every test that ran passed, once, and none was skipped unheard" downloads every
such artifact of the run and fails on:

- a test that failed, in any run attempt: re-running a failed job is a retry;
- a test that ran with retries allowed or used (Playwright's `retries` and `retry`, a jest test
  invoked more than once by `jest.retryTimes`; `node --test` has no retry);
- a test declared failing (Playwright's `test.fail()`, jest's `test.failing`), recorded as todo,
  and a title reported twice in one results file (with its project), whose one pass would be heard
  for the other;
- a node test that was dequeued and never finished, because its file exited mid-run: node's
  summary still reads green and names no such test, so the reporter records it failed;
- a skip or todo whose file and title never passed anywhere else in the run, unless
  `tools/ci/quarantine.json` holds it (below);
- a run filtered by name (`--test-name-pattern`, `--test-skip-pattern`, `--test-only`,
  `--test-shard`, jest's `-t` and changed-file modes, Playwright's `--grep`, `--grep-invert`,
  `--project`, `--last-failed`, `--only-changed`, `--test-list` and a config or project `grep`):
  a test filtered out reports nothing at all;
- a job that ran and uploaded nothing, a results file that ends before its runner did or whose
  runner called it red, an artifact that did not arrive, a job the gate does not need, an artifact
  from a job no suite judges, and a job the gate needs that is neither in `SUITES` nor in
  `NON_TEST_JOBS` (so a new test job cannot pass by uploading nothing);
- a test file in a suite's listing (from the head's tree) in which no test passed, a listing
  under the suite's floor in `SUITES`, and a test file renamed out of its suite's listing;
- a test job skipped although the base's `scopeOf` (`tools/ci/scopeOf.mjs`) over the change runs
  its suite, so a head's scope job cannot skip what the base would run.

A skip that is fine passes elsewhere: the win32-only loop tests skip in `harness` and pass in
`harness-windows`. A skip nothing else runs — an integration suite without Postgres, a test that
needs `gh` without a token — is red, which is what replaced verify's grep of the log. A test is
keyed by its spec file, not by where `test()` was called, so a test a shared helper registers in
two specs is two tests; and a node test file that registered no test is not counted as a pass for
the wrapper node reports in its place.

A flake that cannot be fixed the day it is seen may wait in the quarantine, bounded by base code:
an entry the base does not hold verbatim is an addition, and an addition is red unless the pull
request changes `tools/ci/quarantine.json` and nothing else. Every entry is red once its day has
passed, unless its `issue` is open and labelled `ci-flake`, and when its `expires` is more than
`QUARANTINE_DAYS` (14) after that issue's `created_at` (both read from the API); an issue holds one
test, and a test the base holds under one issue cannot move to another. A ledger over
`QUARANTINE_CAP` (5) holds nothing. So an expiry renews only up to its issue's fourteenth day, and
past that only through a new issue for a test the base no longer holds. Loosening any bound is a
change to `tools/ci/test-verdict.mjs`, which is a `JUDGES` file and takes effect only once it is
the base.

The gate runs the base's copy of `tools/ci/test-verdict.mjs`, extracted with `git archive`: `HEAD^1`
of the merge commit on a pull request, `HEAD` on a push to main, and `origin/main`'s tip on a
dispatch or a schedule; the judge reds when `BASE` is `HEAD` on anything but a push to main. A base
without the judge is red, and so is a base that deleted or renamed it: a head never judges itself.

The records are the head's: every test job runs the head's reporters through the head's configs.
So the base's judge names a change to that wiring on every run, in a `Runners' wiring changed` error
annotation and the gate's summary line, and reds it beside any file the base's `.github/CODEOWNERS`
gives no reviewer (the last matching line decides, and a line naming no owner un-owns, as on
GitHub). The wiring is derived, at the base and at the head, by `wiringOf` in
`tools/ci/test-verdict.mjs`: `jest.config.js` and `tests/e2e/playwright*.config.ts`, every file they
name as a `reporter`, `reporters`, `globalSetup`, `globalTeardown`, `testEnvironment`, `setupFiles`,
`setupFilesAfterEnv`, `moduleNameMapper`, `resolver`, `runner`, `testRunner`, `testSequencer`,
`transform` or `snapshotResolver`, every file a judged suite's
`package.json` script names (`--test-reporter`, `--import`, the launcher), and every file those
import, transitively; plus `package.json` when a script that runs a suite or names a runner differs.
So a budget reporter that rewrites a result to "passed" before the results reporter reads it is
wiring, and so is a reporter a config newly names, and so is a native test environment that empties
a failed test's errors at `test_done`. `tests/tooling/targetFreeze.test.ts` holds every
derived file owned in `.github/CODEOWNERS`. A reporter change still lands, beside owner-reviewed
files only. Which jobs a change runs is `JOBS` in `tools/ci/scopeOf.mjs`: `scope.mjs` prints it as the
scope job's `jobs` output, every job's `if:` reads its own key, and the verdict reds a job the base's
scope runs that was skipped. On a push to main the scope is not bound, since the scope job skips a
tree its pull request already passed. The verdict, the ledger, the reporters, `gate.mjs`,
`scope.mjs`, `scopeOf.mjs`, `ci.yml`, `package.json` and every derived wiring file are `JUDGES` in
`tools/ci/target-freeze.mjs`, rendered into `.github/CODEOWNERS` beside
rule 52's targets but frozen with nothing. Text from the head is escaped before it reaches a
`::error::` line. `tests/tooling/testVerdict.test.ts` plants every bypass in a scratch project, runs
the real runner over it with its real reporter, and asserts the verdict over that output is red.

What still runs early, before any test: `murlan/no-focused-test` in `eslint.guards.cjs` and
Playwright's `forbidOnly` on CI. Both are cheap signals; the gate is the guarantee.

**Limits.** The judge is the base's, but on a pull request `ci.yml` is the head's, so the base's
judge guards only a head that leaves the workflow alone: a change to `ci.yml` can drop a reporter,
an upload, or the gate step itself, or run a judge of its own, and so can a test that forges or
deletes its own results file. `JUDGES` routes such a change to the owner, but CODEOWNERS binds
nothing until the ruleset requires code-owner review (`docs/agents/target-freeze.md`), so today
review is the only thing in the way. `.github/workflows/test-verdict.yml` guards against
accidental drift, a dropped reporter, upload or gate step, and not against deliberate forgery: on
`workflow_run` it runs main's copy of itself and of the judge once CI completes, over the merge
commit CI tested, as `ci.yml` recorded it (red unless its tree is the head merged onto a commit the
base branch has held, so a base that moved during the run changes nothing), rebuilds the gate's needs
from the run's latest jobs by main's names (a need CI never ran is red), and posts the
`Test verdict` check on the pull request's head; a cancelled run is skipped only when a newer run
or head replaced it. It binds once the ruleset requires that check. A head's `ci.yml` that writes
passing records, or posts a check of any name through the API, still gets through, as does a
record of a clean merge onto an older commit the base held, which hides a newer base change: that
stays open (#1988 item 36) until the repository has the workflows rule, by the move to an organization,
or is private. `ci.yml` counts as wiring, so a change to it beside a file CODEOWNERS gives no
reviewer is red. The base's judge reads records the head's wiring wrote. A wiring change beside
owner-reviewed files only is green on the owner's review alone, and that review is all that stands
between a forged "passed" and a merge. The derivation reads only the hook keys above and static relative imports:
the head's own test files and the helpers they import, a module loaded by a computed path or a
package name, and the runner packages and their versions can all make a test report a pass, and
none of them is wiring. The `workflow_run` check above does not close it
either, since CI's artifacts are still the head's; only a run with main's configs and reporters would.
A runner that stops at a test's own early `return` reports a pass. A skip is heard by file and
title, not by project or platform: an android-only skip passes on the ios run of the same test
(`tableRelocksAfterEntry.test.tsx`). Every workflow but `ci.yml` (`maestro.yml`, `ios.yml`, the
nightly and soak runs) runs outside CI gate, and its results are not judged; `maestro.yml`'s retry
re-runs a flow that never started because the emulator did not boot.
