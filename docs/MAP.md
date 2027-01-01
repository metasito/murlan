# Map

Loaded with `CLAUDE.md` in every session. Where things are and what decides them; open the doc a row
names when the change reaches it, by section, and never in full for one question.

```
app/ screens → components/GameTable.tsx (one table, props only)
             → context/ GameContext (offline) | OnlineGameContext (online: intents out, state in)
             → lib/game/ the rules, bots and match flow, the same code on phone and server
online:  server/socket/ intents → server/game/tableRouter.ts → tableHandlers.ts (the one mutator)
         → server/store/ Postgres is the record, Redis carries messages between instances
shared/  what both sides parse: protocol, schemas, database tables
```

Beside the code: `docs/` (product, engineering, operations, agents, adr, research), `legal/` (served by the
app), `store/` and `website/` (what is published elsewhere), `infra/` (the machine), `deploy/` (the release
contract), `config/` (tool settings), `scripts/` (what a person or a build runs), `tools/` (CI, releases and
the agents' own). `README.md` lists every folder and every command.

| To change | Start in | Read | Tests |
| --- | --- | --- | --- |
| A rule of play, scoring | `lib/game/gameEngine.ts` | `docs/product/GAME-RULES.md`; why: `docs/product/GAME-DECISIONS.md` | `tests/engine/`, `tests/model/` |
| A bot's play | `lib/game/bot.ts` | `CONTEXT.md` | `tests/bots/` |
| Turn clock, who acts | `lib/game/turnSchedule.ts` | the turn clock row of `docs/product/GAME-DECISIONS.md` | `tests/engine/`, `tests/server/` |
| Disconnect, rejoin | `context/useRejoin.ts`, `server/game/tableHandlers.ts` | `docs/product/DISCONNECT-POLICY.md` | `tests/integration/` |
| Socket messages | `shared/protocol.ts`, `shared/socketSchemas.ts` | `docs/engineering/ARCHITECTURE-ONLINE.md` §3 | `tests/server/`, `tests/integration/` |
| Stored data | `shared/schema.ts`, `migrations/` | `docs/engineering/ARCHITECTURE-ONLINE.md` §4 | `tests/server/`, `tests/integration/` |
| Server, releases, backups, app updates | `tools/release/`, `infra/`, `deploy/`, `docs/operations/OPERATIONS.md` | `docs/operations/HOSTING.md`, `docs/adr/0032-self-hosted-on-one-vm.md` | `tests/server/deployRuntime.test.ts`, `tests/tooling/infraScripts.test.ts`, `tests/tooling/release*.test.ts`, `tests/tooling/appUpdate.test.ts` |
| Accounts, HTTP | `server/http/routes/` | `docs/engineering/ARCHITECTURE.md` §7 | `tests/integration/` |
| The table's layout | `components/tableLayout.ts`, `components/seatLayout.ts` | `docs/engineering/ARCHITECTURE.md` §6 | `tests/ui-rules/`, `tests/e2e/` |
| Card motion, landings | `components/flightPose.ts`, `components/table/` | `docs/adr/0008-the-throw-is-the-lantern-mockups.md` | `tests/ui-rules/`, `tests/e2e/` |
| Colours, type, timing | `lib/tokens.ts`, `lib/theme.ts` | `components/CLAUDE.md` | `tests/ui-rules/` |
| Card art | `scripts/art/cards/` | `docs/engineering/CARD-ART.md` | `tests/tooling/cardArt.test.ts` |
| Sound, haptics | `lib/device/feedback.ts` | `docs/adr/0009-audio-and-haptics-libraries.md` | `tests/native/` |
| Words on screen | `locales/en.ts`, then `it.ts`, `sq.ts` | `docs/product/LOCALE-GLOSSARY.md` | `tests/ui-rules/i18n.test.ts` |
| Store listing, public site, legal texts | `store/README.md`, `website/`, `legal/` | `store/README.md` | `tests/tooling/storeKit.test.ts`, `tests/server/legalPages.test.ts` |
| CI, the agents' tools | `.github/workflows/`, `tools/` | `tools/README.md`, `docs/agents/suites.md` | `tests/tooling/` |

**Which checks a change runs is its folder** (table: `tools/README.md`): the app runs all; `server/` no native tests;
`tests/native/` and `tests/e2e/` their own suite; `tools/suites/` the suite it serves; `docs/`, `infra/`, `deploy/`,
the rest of `tools/`, `scripts/` and `tests/` none of the app's suites. Put a file where the jobs that read it run.

**Search these, never read them whole:** `locales/*.ts`, `components/GameTable.tsx`,
`context/OnlineGameContext.tsx`, `lib/game/gameEngine.ts`, `config/eslint/guards.cjs`,
`.github/workflows/ci.yml`, `docs/product/GAME-DECISIONS.md`, `docs/engineering/WEB-PERF.md`, `tests/fixtures/`.

**Ready commands — use these rather than hand-rolling the same thing:**
- `npm run agent:check` — typecheck, lint and the tests the change can break, once before a push.
- `node scripts/ci.mjs [pr|branch|sha] [--wait]` — a head's CI: counts, failed jobs, failing
  tests, saved log. Never poll check-runs or sleep by hand.
- `node scripts/shot.mjs <screen|state…> [--phone|--desktop] [--motion]` — screenshots; `--list`.
