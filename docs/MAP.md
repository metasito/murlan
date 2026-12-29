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

| To change | Start in | Read | Tests |
| --- | --- | --- | --- |
| A rule of play, scoring | `lib/game/gameEngine.ts` | `docs/GAME-RULES.md`; why: `docs/GAME-DECISIONS.md` | `tests/engine/`, `tests/model/` |
| A bot's play | `lib/game/bot.ts` | `CONTEXT.md` | `tests/bots/` |
| Turn clock, who acts | `lib/game/turnSchedule.ts` | the turn clock row of `docs/GAME-DECISIONS.md` | `tests/engine/`, `tests/server/` |
| Disconnect, rejoin | `context/useRejoin.ts`, `server/game/tableHandlers.ts` | `docs/DISCONNECT-POLICY.md` | `tests/integration/` |
| Socket messages | `shared/protocol.ts`, `shared/socketSchemas.ts` | `docs/ARCHITECTURE-ONLINE.md` §3 | `tests/server/`, `tests/integration/` |
| Stored data | `shared/schema.ts` | `docs/ARCHITECTURE-ONLINE.md` §4 | `tests/server/`, `tests/integration/` |
| Server, releases, backups | `docs/HOSTING.md` | `docs/adr/0032-self-hosted-on-one-vm.md` | `tests/server/deployRuntime.test.ts` |
| Accounts, HTTP | `server/http/routes/` | `docs/ARCHITECTURE.md` §7 | `tests/integration/` |
| The table's layout | `components/tableLayout.ts`, `components/seatLayout.ts` | `docs/ARCHITECTURE.md` §6 | `tests/ui-rules/`, `tests/e2e/` |
| Card motion, landings | `components/flightPose.ts`, `components/table/` | `docs/adr/0008-the-throw-is-the-lantern-mockups.md` | `tests/ui-rules/`, `tests/e2e/` |
| Colours, type, timing | `lib/tokens.ts`, `lib/theme.ts` | `components/CLAUDE.md` | `tests/ui-rules/` |
| Card art | `scripts/art/cards/` | `docs/CARD-ART.md` | `tests/tooling/cardArt.test.ts` |
| Sound, haptics | `lib/device/feedback.ts` | `docs/adr/0009-audio-and-haptics-libraries.md` | `tests/native/` |
| Words on screen | `locales/en.ts`, then `it.ts`, `sq.ts` | `docs/LOCALE-GLOSSARY.md` | `tests/ui-rules/i18n.test.ts` |
| The server, backups, app updates | `infra/` | `docs/OPERATIONS.md`; design: `docs/HOSTING.md` | `tests/tooling/infraScripts.test.ts` |
| CI, the agent loop | `.github/workflows/`, `tools/` | `docs/agents/loop-harness.md` | `tests/tooling/`, `tools/loop/tests/` |

**Search these, never read them whole:** `locales/*.ts`, `components/GameTable.tsx`,
`context/OnlineGameContext.tsx`, `lib/game/gameEngine.ts`, `eslint.guards.cjs`,
`.github/workflows/ci.yml`, `docs/GAME-DECISIONS.md`, `docs/WEB-PERF.md`, `tests/fixtures/`.

**Ready commands — use these rather than hand-rolling the same thing:**
- `npm run agent:check` — typecheck, lint and tests before a push.
- `node scripts/ci.mjs [pr|branch|sha] [--wait]` — a head's CI: counts, failed jobs, failing
  tests, saved log. Never poll check-runs or sleep by hand.
- `node scripts/shot.mjs <screen|state…> [--phone|--desktop] [--motion]` — screenshots; `--list`.
