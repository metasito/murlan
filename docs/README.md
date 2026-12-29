# Docs index

Every document under `docs/` is reachable from here or from `docs/adr/README.md`. A plan, a
research note or a design spec is a working artefact and is deleted once the work it describes
lands — see `docs/adr/README.md`'s note on that policy. What remains below is meant to stay: each
row is the condition that should send you to that file, not just its subject.

## Product

| Document | Read it when… |
|---|---|
| [`BRIEF.md`](BRIEF.md) | You need what Murlan is, what's decided, and what's still open before proposing a change to scope. |
| [`GAME-RULES.md`](GAME-RULES.md) | You're changing or questioning a rule of play — the canonical spec, sourced and cross-checked against the tradition. |
| [`GAME-DECISIONS.md`](GAME-DECISIONS.md) | You need why a rule is the way it is, or you're recording a new decision about play. |
| [`DISCONNECT-POLICY.md`](DISCONNECT-POLICY.md) | You're touching reconnect, seat vacancy or timeout behaviour — the owner-decided policy, clause by clause. |
| [`LOCALE-GLOSSARY.md`](LOCALE-GLOSSARY.md) | You're writing or reviewing copy in Italian or Albanian — the one word per term in each language, its source, and the voice. |
| [`FEEL-BAR.md`](FEEL-BAR.md) | You're judging whether a moment (a play, a win, a reconnect) feels good enough to ship — the bar it's judged against. |
| [`CARD-ART.md`](CARD-ART.md) | You're rendering or changing card art — sources, bake, licences. |
| [`MUSIC.md`](MUSIC.md) | You're changing the music — sources, licences, the native encode. |
| [`SOUNDS.md`](SOUNDS.md) | You're changing sound effects — sources and licences. |

## Operating the repo

| Document | Read it when… |
|---|---|
| [`agents/checks.md`](agents/checks.md) | You need to know which check catches a given class of bug, what it costs, or where the trap that passes every check is written up. |
| [`agents/suites.md`](agents/suites.md) | You're running a suite, or a row of the checks table sends you to its recipe (nightly pixels, reconnect, shadows, differential, mutation). |
| [`agents/play-check.md`](agents/play-check.md) | Your change moves, opens, closes, waits or takes a press — what to do to it, and the driver that films it. |
| [`agents/traps.md`](agents/traps.md) | A green run is about to be believed, a red one has no explanation, or a shared style may not render on web. |
| [`agents/device-runs.md`](agents/device-runs.md) | You need a simulator, emulator, phone capture, the diagnostics bench, or the release checklist. |
| [`agents/loop-harness.md`](agents/loop-harness.md) | You're changing `tools/loop/`, the loop's hooks or its evidence key. |
| [`agents/issue-tracker.md`](agents/issue-tracker.md) | You're taking, claiming, or releasing a ticket — the queue, labels and `gh` invocations. |
| [`agents/writing-tickets.md`](agents/writing-tickets.md) | You're writing an issue body, working a wayfinder map, or triaging a pull request. |
| [`agents/RULES.md`](agents/RULES.md) | You need the numbered rule a citation elsewhere points at, or you're about to break an invariant and want to check first. |
| [`HOSTING.md`](HOSTING.md) | You're setting up the server, releasing, restoring, or changing what a release must stay compatible with. |
| [`OPERATIONS.md`](OPERATIONS.md) | You're setting up the server step by step, doing maintenance, publishing an app update, or something is down. |
| [`DEPLOY-RUNBOOK.md`](DEPLOY-RUNBOOK.md) | You're deploying, or you're changing the schema. |
| [`BACKEND-HARNESS.md`](BACKEND-HARNESS.md) | You're proving a sockets-per-instance number, a restore, or an alert threshold — the repo-side harnesses and what each cannot prove. |

## Reference

| Document | Read it when… |
|---|---|
| [`MAP.md`](MAP.md) | You need where something lives; it is already loaded with `CLAUDE.md`. |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | You need the layers, data flow, client state or the table's structure before changing how they fit together. |
| [`ARCHITECTURE-ONLINE.md`](ARCHITECTURE-ONLINE.md) | You're changing sockets, table ownership, disconnects or what is stored. |
| [`WEB-PERF.md`](WEB-PERF.md) | You're chasing a frame-rate or jank complaint on the web build, where no first-party profiler exists. |
| [`research/2026-09-25-ci-speed.md`](research/2026-09-25-ci-speed.md) | CI got slower, or you're changing how the browser suite is split — where the time went, per job, step and spec, and what each fix bought. |
| [`research/2026-11-02-latest-stable/REPORT.md`](research/2026-11-02-latest-stable/REPORT.md) | You're bumping a runtime, a service or a dependency, or adopting one of their features: ADR-0015's evidence, kept with `postgres-19.md` beside it; the surveys and raw bench data were deleted once the tickets landed. |
| [`BUNDLE.md`](BUNDLE.md) | You're adding a dependency and want to know what it costs the bundle. |
| [`BETA-PLAYTEST.md`](BETA-PLAYTEST.md) | You're running the beta playtest script with real devices and real people. |
| [`PRIVACY.md`](PRIVACY.md) | You're changing what data the app collects or how it's disclosed to a player — it is served as `/privacy`. |
| [`TERMS.md`](TERMS.md) | You're changing what a player agrees to, or a rule of conduct the service enforces — it is served as `/terms`. |
| [`app-store/README.md`](app-store/README.md) | You're publishing on the App Store: the numbered steps, the texts and pictures to upload, and the command that says what is missing. |
| [`app-store/app-store-connect.md`](app-store/app-store-connect.md) | You're filling in App Store Connect, page by page. |
| [`app-store/technical-compliance.md`](app-store/technical-compliance.md) | You need what App Review checks, with its proof, or what does not work without a production server or mail. |
| [`app-store/research.md`](app-store/research.md) | You're changing the subtitle or keywords — competing games and search words. |
| [`STORE-LISTING.md`](STORE-LISTING.md) | You're submitting to App Store Connect or Google Play, or a change alters what the app collects, so a store answer may now be wrong. |
| [`research/2026-12-27-royale-review/REVIEW.md`](research/2026-12-27-royale-review/REVIEW.md) | You're landing the Murlan Royale redesign or closing its debt — the independent review's findings, where each went, and what only a device, an ear or a source file can close. Delete it when both have landed. |
| [`research/2026-12-25-picture-resolution/REPORT.md`](research/2026-12-25-picture-resolution/REPORT.md) | You're re-exporting pictures or touching the picture-debt ratchet — the measurement behind the 70 pictures drawn larger than they ship. |
| [`perf/README.md`](perf/README.md) | You're making a speed claim or recording a perf manifest — how evidence is generated, never typed. |
| [`research/2026-09-25-test-audit.md`](research/2026-09-25-test-audit.md) | A check stayed green on a real defect, a test passed only on a retry, or you're adding a guard — what each suite missed, and the ratchet now holding it. |
| [`tests/e2e/57-polish-audit/README.md`](../tests/e2e/57-polish-audit/README.md) | You're changing a menu screen's or the table's layout — the measurements and captures `tests/e2e/onlineTableSurvey.spec.ts` and `tests/ui-rules/tableProportions.test.ts` hold it to. |

## Decisions

| Document | Read it when… |
|---|---|
| [`adr/README.md`](adr/README.md) | You're about to touch an area a past decision already settled, or a decision you're making now will outlive this ticket. |
