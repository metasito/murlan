# What makes delivery slow, 2026-12-30

Question (owner): most of the time goes to CI that is slow, flaky and rerun. What costs it, and what
should go? The decisions taken from this are ADR-0035.

## Measured

From GitHub's API: 700 `ci.yml` runs from 2 to 29 December, the jobs of 339 runs since the 15th, and
the logs of the 529 jobs that failed since the 21st.

| What | Found |
|---|---|
| Pull request runs green on the first attempt | 214 of 419; 110 more were cancelled |
| CI runs per branch | 5.7 on average; 21 of 58 branches were green first time |
| Wall time of a green pull request run | 6.5 min; 16.4 min with the device compiles |
| Runner time of one pull request run | 98 min, over a median 34 jobs |
| Device compiles | on 87 of 339 runs; Android 14 min, iOS 9 min, each up to 23 |
| Browser suite | 26 shards; about 83 s of each is set-up |
| Queueing when two runs overlap | 2.4 to 4.1 min |
| main | 36 red of 126 pushes; the nightly 20 red of 26 |

What the red was:

- **Picture tests** led until they were removed on the 29th (#2392).
- **CI judging itself**: the browser report's check of the shard split failed 27 times, and the timing
  budget 19.
- **The dependency audit** in `Lint` failed 11 times, each when an advisory was published, on changes
  that touched no dependency.
- **Bookkeeping tests**: `repoLayout` was red on 15 commits, `textMetrics`' phrase scan on 9,
  `motionEscapes` on 5. None was a defect a player could meet.
- **Flakes**: every browser failure of 29 December after the clean-up was one. A failed test could not
  be rerun green, so each cost a new commit and a whole run.

Every other job (unit, native, build) takes about 200 s, side by side, so the wall time of a pull
request is set by its slowest job and by the queue, not by one suite.

## What others do

- GitHub's free plan runs [20 jobs at once, 5 of them macOS](https://docs.github.com/en/actions/reference/limits).
  One run of 34 jobs queues behind itself. [Merge queues](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)
  need an organization.
- Google runs [only fast, reliable tests before a merge](https://abseil.io/resources/swe-book/html/ch23.html)
  and the slow ones after it. There, [84% of passes that turned to failures involved a flaky
  test](https://testing.googleblog.com/2016/05/flaky-tests-at-google-and-how-we.html), and only failures are rerun.
- Meta: [all real-world tests are flaky to some
  extent](https://engineering.fb.com/2020/12/10/developer-tools/probabilistic-flakiness/); retries are its strongest tool.
- DORA: feedback [in a few minutes, ten at most](https://dora.dev/capabilities/continuous-integration/),
  and [small batches](https://dora.dev/capabilities/working-in-small-batches/).
- Playwright's `--only-changed` [can miss tests](https://playwright.dev/docs/ci), and follows imports, so
  it selects nothing for a change to the app.

## Not looked into

Three `Publish image` failures on 29 December; later runs passed. The release itself is a manual
workflow and was not timed.

## Where one session's time went

The session that made this change, 84 minutes by its own transcript, each minute counted once:

| | Minutes |
|---|---|
| The agent thinking and writing | 21 |
| `agent:check` | 19 |
| Waiting for CI | 19 |
| Tests run one by one | 10 |
| Review and research agents, waited for | 9 |
| GitHub's API, shell | 5 |

`agent:check` took 299 s because it repeated CI's whole node suite. Types and lint are 5 s of it, and
the slowest 33 of 202 related test files most of the rest. With those left to CI, the related tests take
24 s for a component, 58 s for the server's entry, 45 s for the bot and 13 s for a doc.

Of the last 70 merged pull requests, half merged within 43 minutes of their first commit and a tenth took
over 8 hours; the median has 3 commits, a tenth have 25 or more.

## Would a smoke set have been enough?

No. Of the 58 pull request commits since 21 December red on a browser spec that still exists, a set of
19 smoke specs was green on 34, and on 20 of those no other test was red. What it missed was the table's
layout and speed (`tableAtRest`, `lampSeats`, `onlineTableSurvey`, `skiaPerf`), menus that no longer fit,
and `reconnect`. The whole suite took 5.7 minutes with one retry and no device compile, so a change that
can alter the screen runs all of it.
