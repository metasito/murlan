# Tests

Loaded when you read anything under `tests/`. When a cited rule is out of view, see
`docs/agents/RULES.md`; how each suite runs is `docs/agents/suites.md`.

## Before adding a test

- **Search for the test that already covers it**, and add a row to that one's table. A new file is
  for a behaviour no file owns.
- **Name the defect it catches that a player, an operator or CI would notice.** If the only way to
  fail it is to edit the source on purpose, it is a change detector: do not write it.
- **Put it in the cheapest suite that can see the defect**: a pure function (`tests/engine/`,
  `tests/ui-rules/`), then the server (`tests/server/`, `tests/integration/`), then a component
  (`tests/native/`), then the browser (`tests/e2e/`), which sees layout by CSS and costs the most. How a phone lays it out: `tests/native/nativeLayout.test.tsx`.
- **A helper lives with the suite that loads it**: `tests/native/helpers/`, `tests/e2e/helpers/`, or
  `tests/support/` when both do. `tests/helpers/` is the node tests' own, and a change there runs neither suite.
- **Assert what comes out, not how it is written.** Reading source text is the last resort, for a
  shape no run can show; a lint rule in `config/eslint/guards.cjs` comes before a scan.
- **One case per branch or boundary.** Ten inputs down one path are one test.

## When a change breaks a test

- **The behaviour changed on purpose**: change the test in the same commit.
- **The behaviour did not change**: the test was tied to the implementation. Rewrite it on the
  behaviour, or delete it and name the test that still catches the defect.

## Deleting one

Say which holds: a named surviving test fails for the same planted defect, the thing it guarded is
gone, or it is a change detector. If none does, it stays.

## Browser specs

- **Step the clock instead of waiting** (`tests/e2e/helpers/virtualClock.ts`) wherever real time is
  not what the spec measures: a played round costs its real seconds on every run.
- **Reach a state by seeding it**, not by playing to it, unless the play is the subject.
