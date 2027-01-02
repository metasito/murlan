# Docs index

| Folder | Holds |
| --- | --- |
| [`product/`](#product) | What the game is and how it should play |
| [`engineering/`](#engineering) | How it is built |
| [`operations/`](#operations) | How it runs: hosting, releases, incidents |
| [`agents/`](#agents) | How work is done here: rules, checks, tickets |
| [`adr/`](adr/README.md) | Decisions, each with its reasons; its own index |
| [`research/`](#research) | Evidence behind a decision |
| [`MAP.md`](MAP.md) | Where to start for each kind of change |

Legal texts are in [`legal/`](../legal/README.md), the App Store kit in [`store/`](../store/README.md) and the public
site in [`website/`](../website/README.md). A plan or a design spec is deleted once its work lands; what is here is
meant to stay, and each row says when to open it.

## Product

| Document | Read it when… |
|---|---|
| [`BRIEF.md`](product/BRIEF.md) | You need what Murlan is, what is decided and what is open, before proposing a change to scope. |
| [`GAME-RULES.md`](product/GAME-RULES.md) | You're changing or questioning a rule of play. |
| [`GAME-DECISIONS.md`](product/GAME-DECISIONS.md) | You need why a rule is the way it is, or you're recording a new decision about play. |
| [`DISCONNECT-POLICY.md`](product/DISCONNECT-POLICY.md) | You're touching reconnect, seat vacancy or timeouts. |
| [`LOCALE-GLOSSARY.md`](product/LOCALE-GLOSSARY.md) | You're writing or reviewing Italian or Albanian. |
| [`FEEL-BAR.md`](product/FEEL-BAR.md) | You're judging whether a moment feels good enough to ship. |
| [`BETA-PLAYTEST.md`](product/BETA-PLAYTEST.md) | You're running the beta playtest with real people. |

## Engineering

| Document | Read it when… |
|---|---|
| [`ARCHITECTURE.md`](engineering/ARCHITECTURE.md) | You need the layers, the data flow, client state or the table's structure. |
| [`ARCHITECTURE-ONLINE.md`](engineering/ARCHITECTURE-ONLINE.md) | You're changing sockets, table ownership, disconnects or what is stored. |
| [`WEB-PERF.md`](engineering/WEB-PERF.md) | The web build is slow or janky. |
| [`perf/README.md`](engineering/perf/README.md) | You're making a speed claim: how its evidence is generated. |
| [`BUNDLE.md`](engineering/BUNDLE.md) | You're adding a dependency or an asset and want to know what ships, and how to measure its cost. |
| [`CARD-ART.md`](engineering/CARD-ART.md) | You're rendering or changing card art. |
| [`MUSIC.md`](engineering/MUSIC.md), [`SOUNDS.md`](engineering/SOUNDS.md) | You're changing the music or a sound effect: sources, licences, encoding. |
| [`tests/e2e/online-table-record/README.md`](../tests/e2e/online-table-record/README.md) | You're changing the table's layout: the measurements it is held to. |

## Operations

| Document | Read it when… |
|---|---|
| [`HOSTING.md`](operations/HOSTING.md) | You're releasing, or you need where anything runs and why. Start here. |
| [`OPERATIONS.md`](operations/OPERATIONS.md) | You're setting up the server, doing maintenance, publishing an app update, or something is down. |
| [`DEPLOY-RUNBOOK.md`](operations/DEPLOY-RUNBOOK.md) | You're changing the schema, or you need an environment variable, a health path or the container. |
| [`BACKEND-HARNESS.md`](operations/BACKEND-HARNESS.md) | You're proving a load figure, a restore or an alert threshold. |

## Agents

| Document | Read it when… |
|---|---|
| [`RULES.md`](agents/RULES.md) | A rule is cited by number. |
| [`checks.md`](agents/checks.md) | You need which check catches a kind of bug, and what it costs. |
| [`suites.md`](agents/suites.md) | You're running a suite. |
| [`traps.md`](agents/traps.md) | A green run is about to be believed, or a red one has no explanation. |
| [`play-check.md`](agents/play-check.md) | Your change moves, opens, closes or takes a press: how to try it. |
| [`device-runs.md`](agents/device-runs.md) | You need a simulator, an emulator, the diagnostics bench or the release checklist. |
| [`issue-tracker.md`](agents/issue-tracker.md) | You're taking, claiming or releasing a ticket. |
| [`writing-tickets.md`](agents/writing-tickets.md) | You're writing an issue or triaging a pull request. |

## Research

| Document | Read it when… |
|---|---|
| [Invites and a full game](research/2026-12-29-invites-and-full-game/REPORT.md) | You're building friend invites or push (#2412 to #2415), or asking what the game still lacks. |
| [Delivery speed](research/2026-12-30-delivery-speed.md) | CI or releases feel slow: what takes the time, and what was tried. |
| [CI speed](research/2026-09-25-ci-speed.md) | You're changing how the browser suite is split. |
| [Test audit](research/2026-09-25-test-audit.md) | A check stayed green on a real defect, or you're adding a guard. |
| [Library tuning](research/2026-12-28-library-tuning/REPORT.md) | You're about to tune a library: what was adopted, and what was tried and refused. |
| [Latest stable](research/2026-11-02-latest-stable/REPORT.md) | You're bumping a runtime, a service or a dependency. |
| [Table performance](research/2026-11-03-table-perf/REPORT.md) | You're making the table faster on a phone. |
| [Picture resolution](research/2026-12-25-picture-resolution/REPORT.md) | You're re-exporting pictures. |
| [Royale review](research/2026-12-27-royale-review/REVIEW.md) | You're closing the redesign's debt. Delete it when that is done. |
| [Apple platforms](research/2027-01-02-apple-platforms/REPORT.md) | You're putting the app on iPad, Mac, Vision Pro, Apple TV or iPhone Duo. |
