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
  app's own `ensureSchema()`, so each run also tests that boot-time migration works on a
  database that has never seen it. `tests/helpers/gameDriver.ts` is the shared "play a real hand
  to completion" machinery every suite needing `handleRoundOver`'s writes rides.
  ```sh
  node scripts/dev/dev-stack.mjs up
  export $(node scripts/dev/dev-stack.mjs env | grep -E '^(DATABASE|REDIS)_URL=')
  node --test tests/integration/<file>.test.ts
  ```
  An empty `DATABASE_URL` or `REDIS_URL` means every test silently skips. Each server takes its
  own schema, and the Redis keyspace named after it, and drops both, so runs don't collide and the container can stay up between runs of one sitting
  (`node scripts/dev/dev-stack.mjs down` when you're done).
- **Web e2e** plays real matches, offline and online, against the real server, in Italian, and
  rebuilds the bundle first; `E2E_SKIP_BUILD=1` reuses the last one (rule 5). Two
  runs at once are safe, each takes its own port (#491). Reach a table without playing to one:
  `openSeededGame(page, baseURL, 4)` (`tests/e2e/helpers/offlineSeed.ts`).
- **Android (Maestro)** and **iOS** are the two device jobs —
  `docs/agents/device-runs.md`.

## Mutation

`npx stryker run config/stryker.config.mjs --mutate <file>` finds a mutant of `lib/game/` or
`server/game/` no node test notices; never a gate. `.github/workflows/mutation.yml`, started by
hand (`gh workflow run mutation.yml`), runs every file, cut into line ranges spread over `SHARDS` jobs (`tools/ci/mutation.mjs`), and
files the survivors under `mutation`. A run starts from the last one's results and measures every
mutant afresh once in `REFRESH_WEEKS`. A mutant it must rerun meets
its last killer first, and one that survived meets only the tests that changed (`hintsFor`). A range
whose mutants no test ran is red in its own job: add the test that runs those lines to `EXTRA_TESTS`.

## The nightly pixel specs

No spec compares the game with a committed picture (ADR-0031): a change of look is read on its
captures (rule 55). The pixel specs (every `*.nightly.spec.ts`; `tests/e2e/tiers.mjs` holds the tiers, and the suffix is
the tier) are out of pull-request CI: `.github/workflows/parity-nightly.yml` runs them nightly,
report-only, and files a red run under `parity`. Locally,
`npx playwright test --config tests/e2e/playwright.parity.config.ts` runs them all, or one file
named after it (the default config ignores them, so rule 3's command finds no test).

Started by hand (`gh workflow run parity-nightly.yml`), that workflow also runs the whole browser suite in WebKit, Safari's
engine (`E2E_BROWSER=webkit`). It gates nothing, and a spec that opens a Chromium debugging session fails there by nature.
`-f specs=homeCardField` runs that one spec there and nothing else, in about five minutes.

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
`docs/product/GAME-RULES.md` § Decisions row; a new wave's baseline is one commit, the new `baseline` and
emptied `entries`.

It catches a seeded match playing differently from the baseline with no entry naming why, an
entry that no longer differs or now first differs elsewhere, a table that compared nothing, a
match that errored, a HEAD with no transitions; at the deepest level both trees offer
(`onTransition`, else round level), held to the file's `level`. About 25 s a tree for 600 matches;
about 5 s to bisect one match over ~550 commits.

## A flake gets one retry, and is named

Rule 53 is judged from what the runners report, not from what the source says. Each of `npm test`,
`test:native` and `test:e2e` carries a results reporter (`tools/ci/results-*.mjs`,
through `tools/suites/results-writer.mjs`) that writes one JSON-lines file per runner invocation into
`$MURLAN_TEST_RESULTS`: a `run` record naming the runner and every name filter it ran under, one
`test` record per test with its status and its retry attempt, and an `end` record with the
runner's own verdict. The writer unsets the variable for the runner's children, so a nested run
inside a test writes nothing. Each test job uploads the directory as
`test-results-<job>-<shard>-<attempt>`, even when the job fails, and errors if it is empty.

CI gate's step "Every test that ran passed, and none was skipped unheard" downloads every such
artifact of the run, each shard's newest attempt alone. A browser or native test that failed and
then passed on its one second try (`playwright.config.ts`, `tests/native/setup.ts`; `node --test`
has none) is green, and named in a `Flaky test` warning on the run. The step fails on:

- a test that failed and did not pass on its second try;
- a test that ran with more than `RETRIES` (1) retries allowed or used;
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
- a test file in a suite's listing (from the head's tree) in which no test passed (on a pull
  request, of the browser specs `pullRequestSpecs` in `tools/ci/pullRequestSpecs.mjs` says it runs), a listing
  under the suite's floor in `SUITES`, and a test file renamed out of its suite's listing;
- a test job skipped although `scopeOf` (`tools/ci/scopeOf.mjs`) over the change runs its suite.

A skip is fine only when the same test passed elsewhere in the run. One nothing else runs — an integration suite without Postgres, a test that
needs `gh` without a token — is red, which is what replaced verify's grep of the log. A test is
keyed by its spec file, not by where `test()` was called, so a test a shared helper registers in
two specs is two tests; and a node test file that registered no test is not counted as a pass for
the wrapper node reports in its place.

A flake that fails both tries too often to wait for its fix may wait in the quarantine:
an entry the base does not hold verbatim is an addition, and an addition is red unless the pull
request changes `tools/ci/quarantine.json` and nothing else. Every entry is red once its day has
passed, unless its `issue` is open and labelled `ci-flake`, and when its `expires` is more than
`QUARANTINE_DAYS` (14) after that issue's `created_at` (both read from the API); an issue holds one
test, and a test the base holds under one issue cannot move to another. A ledger over
`QUARANTINE_CAP` (5) holds nothing. So an expiry renews only up to its issue's fourteenth day, and
past that only through a new issue for a test the base no longer holds.

The gate compares with `HEAD^1` of the merge commit on a pull request, `HEAD` on a push to main
or a release branch, and `origin/main`'s tip on a dispatch or a schedule; the judge reds when `BASE`
is `HEAD` on anything but such a push.

The records are the head's: every test job runs the head's reporters through the head's configs.
So the judge names a change to that wiring on every run, in a `Runners' wiring changed`
notice and the gate's summary line, for whoever reviews the change; it reds nothing, since no review
is required that a red could enforce. The wiring is derived, at the base and at the head, by `wiringOf` in
`tools/ci/test-verdict.mjs`: `jest.config.js` and `tests/e2e/playwright*.config.ts`, every file they
name as a `reporter`, `reporters`, `globalSetup`, `globalTeardown`, `testEnvironment`, `setupFiles`,
`setupFilesAfterEnv`, `moduleNameMapper`, `resolver`, `runner`, `testRunner`, `testSequencer`,
`transform` or `snapshotResolver`, every file a judged suite's
`package.json` script names (`--test-reporter`, `--import`, the launcher), and every file those
import, transitively; plus `package.json` when a script that runs a suite or names a runner differs.
So a budget reporter that rewrites a result to "passed" before the results reporter reads it is
wiring, and so is a reporter a config newly names, and so is a native test environment that empties
a failed test's errors at `test_done`. `tests/tooling/testVerdict.test.ts` holds every
derived file owned in `.github/CODEOWNERS`. Which jobs a change runs is `TABLE` in `tools/ci/scopeOf.mjs`, read as folders in `tools/README.md`: `scope.mjs` prints it as the
scope job's `jobs` output, every job's `if:` reads its own key, and the verdict reds a job the
scope runs that was skipped. On such a push the scope is not bound, since the scope job runs the
browser suite alone on a tree its pull request already passed. The verdict, the ledger, the reporters, `gate.mjs`,
`scope.mjs`, `scopeOf.mjs`, `pullRequestSpecs.mjs`, `ci.yml`, `package.json` and every derived wiring file are listed in
`.github/CODEOWNERS`, which is written by hand. Text from the head is escaped before it reaches a
`::error::` line. `tests/tooling/testVerdict.test.ts` plants every bypass in a scratch project, runs
the real runner over it with its real reporter, and asserts the verdict over that output is red.

What still runs early, before any test: `murlan/no-focused-test` in `config/eslint/guards.cjs` and
Playwright's `forbidOnly` on CI. Both are cheap signals; the gate is the guarantee.

**Limits.** The judge, `ci.yml` and the reporters are all the head's, so the gate catches accidents
and not forgery: a change to any of them can drop a reporter, an upload or the gate step, and review
is what stands in the way. `ci.yml` counts as wiring, so a change to it is named in the notice.
CODEOWNERS routes such a change to the owner, but binds nothing until the ruleset requires
code-owner review. The derivation reads only the hook keys above and static relative imports.
A runner that stops at a test's own early `return` reports a pass. A skip is heard by file and
title, not by project or platform: an android-only skip passes on the ios run of the same test
(`tableRelocksAfterEntry.test.tsx`). Every workflow but `ci.yml` (`maestro.yml`, `ios.yml`, the
nightly and soak runs) runs outside CI gate, and its results are not judged; `maestro.yml`'s retry
re-runs a flow that never started because the emulator did not boot.
