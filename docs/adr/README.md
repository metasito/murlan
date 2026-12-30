# Decisions

Read this index; open a record only when it covers the area you are about to change.

An ADR is history and is never rewritten. A decision that no longer holds gets
`**Status:** Superseded by ADR-XXXX` added at the top and nothing else changed.

| # | Title | Status | In one line |
|---|---|---|---|
| [0001](0001-keep-react-native-expo-client-and-replit-host.md) | Keep the React Native/Expo client and the Replit host | Accepted; host clause superseded by 0006 | ≤54 sprites and a 0.96 ms rules engine: no rendering or simulation problem, so no game engine or host change is justified. |
| [0002](0002-a-play-leaves-the-seat-it-was-thrown-from.md) | A play leaves the seat it was thrown from | Superseded by 0008 | A flight starts at the throwing seat's real position, not a fixed unscaled offset in the pile's frame. |
| [0003](0003-cloud-run-already-runs-multiple-instances.md) | Cloud Run already runs the app on multiple instances | Accepted; adapter clause superseded by 0014 | Multi-instance is the deployed reality today, not a deferred future — the ownership/routing protocol is load-bearing, not speculative. |
| [0004](0004-the-queue-loop-serialises-and-owns-the-merge.md) | The queue loop serialises its tickets and the supervisor owns the merge | Superseded by 0038 | One ticket at a time, nothing in memory: ~22% of wall clock buys away supervisor/session disagreement over the live ticket. |
| [0005](0005-the-compiler-is-not-the-enforcer-of-the-adopted-rules.md) | The React Compiler is not the enforcer of the three rules #891 adopted | Accepted | `eslintSuppressionRules` unset: the compiler's penalty (unmemoized production component) is worse than the lint error two source scans give. |
| [0006](0006-the-host-is-no-longer-replit.md) | The host is no longer Replit, and the next one is still to be chosen | Accepted; next host chosen by 0032 | Supersedes ADR-0001's "Stay on Replit for now": the subscription ended, the dev-sync machinery is deleted, and the new host is #1107's to choose. |
| [0007](0007-account-recovery-email-verification-and-password-reset.md) | Account recovery: email verification and password reset | Accepted | Six boxes (migration, token storage, sender, rate limiting, enumeration-safety, session clearing) shipped across #861–#864; source cites them by number. |
| [0008](0008-the-throw-is-the-lantern-mockups.md) | The throw is the lantern mockup's, and its landing is the card's contact | Accepted | The flight is the mockup's pose on one UI-thread clock; every landing effect follows the sampled contact frame, and `impactDelayMs()` is gone. |
| [0009](0009-audio-and-haptics-libraries.md) | Audio is react-native-audio-api and haptics are react-native-turbo-haptics | Accepted; decision 7 superseded by 0029 | expo-audio/expo-haptics go; known defects are guarded in our code; adoption waits for CI builds and a soak on both platforms. |
| [0010](0010-the-loop-on-the-5-5-family.md) | The loop on the 5.5 family: no Haiku executor, effort by round, Opus review | Superseded by 0038 | Opus 5.5: fresh ticket `medium`, fix round `high`, reviewers/refuter `medium`; no advisor/orchestrator; `loop-cost` prices releases; `PreToolUse` guards `onFailure: "block"`. |
| [0011](0011-review-converges-and-the-loop-works-toward-launch.md) | Review converges, and the loop works toward launch | Superseded by 0038 | One Opus reviewer; only Blocking holds; at most 3 reviews, none lands at the cap; the loop files no agent work; picker: main-red, ci-flake, Launch. |
| [0012](0012-a-rules-model-is-a-test-oracle.md) | A rules model under tests/model/ is a test oracle, not a second copy | Accepted | A model written from `docs/product/GAME-RULES.md` alone and compared with the engine by fast-check is merged with it by the comparison, so rule 48 holds; it imports nothing from `lib/` at runtime. |
| [0013](0013-a-move-intent-names-the-turn-it-was-made-against.md) | A move intent names the turn it was made against | Accepted | Every play, pass and giveback carries an opaque `turn` token naming the state it was made against; the table drops a stale one, so a retry is not applied twice; protocol 13. |
| [0014](0014-postgres-is-the-record-redis-carries-the-hot-path.md) | Postgres is the record, Redis carries the hot path, a move is an event | Accepted; Redis 7 engine superseded by 0015, decision 9's "no mixed-deploy compatibility" by 0032 | `NOTIFY` capped the cluster near 650 moves/s, so Redis carries channel, inboxes, presence, rate limits; owner epoch fences table writes. Supersedes 0003's adapter clause. |
| [0015](0015-every-runtime-and-service-on-its-latest-usable-stable-release.md) | Every runtime and service on its latest usable stable release | Accepted; Postgres/Valkey by 0016, TS/ESLint by 0017 | Postgres 18, Valkey 8.1 over Redis 7, Node 26 everywhere, Expo SDK 58, zod 4, current CI actions. |
| [0016](0016-postgres-19-and-valkey-9-now.md) | Postgres 19 and Valkey 9 now, and their own commands in place of ours | Accepted | Postgres 16 to 19 at GA (`uuid`, `uuidv7()`, skip scan, `transaction_timeout`); Valkey 9.1 over Redis 7, `DELIFEQ`/`SET … IFEQ`/`XADD … NOMKSTREAM` over our Lua; host must run both. Supersedes 0015's 1-2. |
| [0017](0017-eslint-10-without-the-expo-preset-and-typescript-7-for-typecheck.md) | ESLint 10 without the Expo preset, and TypeScript 7 for `typecheck` | Accepted; strict check by 0040 | `config/eslint/base.cjs` keeps every `eslint-config-expo` rule; TS 7 runs `typecheck`, 6 stays for API, typescript-eslint, `typecheck:strict`. Supersedes 0015 decision 5's TS/ESLint clauses. |
| [0018](0018-the-skia-table-is-held-to-counted-budgets.md) | The Skia table is held to counted budgets, and to no time budget | Accepted; budgets by 0025 | `tests/e2e/skiaPerf.spec.ts` gates draws and style writes at 4x CPU, at rest and through a turn. A pure-CPU regression passes. |
| [0019](0019-the-ruleset-stays-under-its-line-cap.md) | The ruleset stays under its line cap | Accepted | `RULES.md` keeps its line cap; a rule that does not fit merges or retires another in review. |
| [0020](0020-the-table-at-rest-plays-precomputed-tracks.md) | The table at rest plays precomputed tracks | Superseded by 0024 | Motion baked per settle. |
| [0021](0021-suits-in-text-fall-back-to-the-system-symbol-face.md) | Suits and a few marks in text fall back to the system symbol face | Accepted | Card art is vector; suits in copy use the platform symbol face. |
| [0022](0022-the-approved-look-is-pictures-of-the-game.md) | The approved look is pictures of the game, not a mockup | Superseded by 0031 | The game was compared with committed pictures of itself. |
| [0023](0023-the-server-tells-a-rejoin-run-its-grace.md) | The server tells a rejoin run its grace, not its deadline | Accepted | `game:rejoin_failed` carries `graceMs`, a duration the client counts from its first ask. |
| [0024](0024-the-table-surface.md) | The table is a still picture | Accepted | Effects idle at rest. |
| [0025](0025-the-old-tables-targets-retire.md) | The old table's targets retire | Accepted | Rest, cost, light and contrast hold on any table. |
| [0026](0026-royale-identity-landscape-and-pacing.md) | Royale identity, landscape, tablet and bot pacing | Accepted; tablet scope superseded by 0034 | `com.metasito.murlan` from first submission; landscape, iPhone only; offline bots quicker, think held only after a play. |
| [0028](0028-boot-ddl-single-baseline.md) | Boot DDL applies one baseline, with no schema history | Superseded by 0033 | `shared/schema.ts` is the whole schema; boot applies only what the catalog shows missing; versioned migrations land before the first non-additive change against live data. |
| [0029](0029-gain-staging-taper-track-trims-and-a-master.md) | Gain staging is a squared taper, per-track trims and a -3 dB master | Accepted | Stored volume is a slider position, gain its square; deck trims level the loops' 4.5 LU; buses sum through a -3 dB master, no limiter. |
| [0030](0030-a-service-worker-keeps-one-build.md) | A service worker keeps one build | Accepted | Pages stay the server's; one opens offline. |
| [0031](0031-no-picture-of-the-game-gates-a-change.md) | No picture of the game gates a change | Accepted | The committed-picture specs are gone; layout, contrast and hand specs stay, and `ui-review` reads a change of look. |
| [0032](0032-self-hosted-on-one-vm.md) | Self-hosted on one VM, released on demand, built for two versions at once | Accepted; decision 4 built but for the two-version CI test, 6 not built | Coolify on one EU VM behind a Cloudflare Tunnel; merge builds, a person releases; a release never ends a match; migration files before launch. |
| [0033](0033-the-schema-is-generated-migration-files.md) | The schema is generated migration files, applied at boot | Accepted | `migrations/` from `drizzle-kit generate`, applied by drizzle's migrator under an advisory lock; a database behind that the role cannot change, or with a file skipped, refuses boot; Squawk lints the SQL. Supersedes 0028. |
| [0034](0034-the-ios-app-runs-natively-on-ipad.md) | The iOS app runs natively on iPad, in landscape | Accepted | `supportsTablet` and `requireFullScreen` on: landscape however the iPad is held; a real-iPad pass is owed before release. |
| [0035](0035-a-fast-pull-request-lane.md) | A fast pull request lane, and the slow tests after the merge | Accepted | A pull request runs what its change can break; device compiles and the audit run on main. |
| [0036](0036-one-place-for-each-kind-of-thing.md) | One place for each kind of thing | Accepted | `store/`, `website/`, `legal/` and `config/` beside the code; `docs/` and `scripts/` in folders; the README is the front door. |
| [0037](0037-every-touch-screen-is-landscape.md) | The app is landscape everywhere, its browser too | Accepted | A browser window taller than wide has its `body` turned by CSS, pointers and insets with it, computers included. |
| [0038](0038-the-ticket-loop-is-retired.md) | The ticket loop is retired | Accepted | No supervisor works the queue: its good parts are `tools/agent/`, `/ticket` and one reviewer |
| [0039](0039-the-stores-age-signal-closes-online-play-under-13.md) | The stores' age signal closes online play to a player under 13 | Accepted | Asked only where Apple or Google says the law requires it, held in memory; under 13 there is no signing in and offline play is whole; every other answer, and none, changes nothing. |
| [0040](0040-typescript-7-does-every-type-check.md) | TypeScript 7 does every type check | Accepted | `typescript` 6 stays only as the library the linter and the scans import |
| [0041](0041-sign-in-with-apple.md) | Sign in with Apple, on iPhone and iPad | Accepted | An account may have no password. Apple is linked to an existing one only by its password and an address both sides verified; deletion revokes Apple's token, best effort. |
| [0042](0042-game-mode-belongs-to-the-phone.md) | Game Mode belongs to the phone, and the app keeps what it declares | Accepted | iOS: declared in Info.plist. Android: declared a game, Battery mode holds the table to 60 Hz, no downscaling; no Performance mode and no Game State call, which would change nothing. |

Number 0027 is reserved by work not yet in this tree (Skia): never reuse it, nor cite it before its
record lands. A new record takes the next number after the highest.

## Writing one

Four headings, in this order: **Context** (what forced the decision, quoting the reporter
where their words exist), **Decision**, **Consequences**, and a `**Status:**` /
`**Date:**` pair under the title. Add a row here in the same commit — the index is what
agents read, and a record nothing points at is a record nobody opens.

Write one only for a decision that constrains future changes. A completed task, a run log
or a session summary is not a decision and does not belong in this directory.

A plan, research note or design spec is a working artefact: deleted once its work lands,
anything worth keeping becomes a record here. `docs/README.md` points at this index.
