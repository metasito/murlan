# Murlan — Architecture

> **Scope of this file:** how the system is built — layers, data flow, socket lifecycle,
> auth, persistence, state management, and the presentational-table refactor. It does not
> cover game rules (`docs/product/GAME-RULES.md`), scope/decisions (`docs/product/BRIEF.md`), outstanding work
> (GitHub Issues, `metasito/murlan`), or deploy mechanics (`docs/operations/DEPLOY-RUNBOOK.md`).

---

## 1. Layers

```
Expo Router app/ (screens)
        │
        ▼
components/GameTable.tsx  ◄── the one presentational game table
        │  (props only — no game-mode branching inside)
        ▼
context/  (GameContext offline, OnlineGameContext online)
        │
        ▼
lib/game/gameEngine.ts (offline: called directly)   server/socket/socket.ts (online: handshake + listeners)
                                                        │
                                                        ▼
                                                server/socket/socketGameplay.ts (one listener per intent)
                                                        │
                                                        ▼
                                                server/game/tableRouter.ts  ◄── applyOrForward: this
                                                        │                  process, or the one
                                                        │                  that owns the room
                                                        ▼
                                                server/game/tableHandlers.ts (applyTableAction)
                                                  + gameTurn.ts / roundOver.ts / dealRound.ts
                                                        │
                                                        ▼
                                                lib/game/gameEngine.ts (same engine, server side)
                                                        │
                                                        ▼
                                                shared/schema.ts + server/store/db.ts (Postgres)
```

- **`lib/game/gameEngine.ts`** is the single rules engine, imported by both the client (offline
  mode) and the server (online mode, authoritative). Deck of 54 (52 + 2 distinguishable
  Jokers) is dealt in full every round — see `docs/product/GAME-RULES.md` §3. There is no reduced-deck
  mode. The bot heuristics live apart from the rules, in `lib/game/bot.ts`, reached only through
  `lib/game/autoMove.ts`.
- **The client sends an intent** (`game:play`, `game:pass`, `game:exchange_give_card`) and renders
  whatever the server broadcasts back — server/CLAUDE.md's server-authority rule covers why.
  `server/socket/socket.ts` is the handshake and the listener wiring only; it never touches game
  state. Every intent lands in a `server/socket/socketGameplay.ts` listener, which resolves the room
  and calls `applyOrForward` (`server/game/tableRouter.ts`) and does nothing else. **The single
  mutator is `applyTableAction` in `server/game/tableHandlers.ts`**, which dispatches to
  `tableMoves.ts` `moveAction` (every play, pass and giveback, through the engine's `applyMove`, landed by
  `commitMove`) / `tableVotes.ts` (`everySeatedVoted`, the one vote gate) / `tableLifecycle.ts`
  `startMatchAction` (with `rehydrateGame`, the only writers of `activeGames`) / `rejoinAction` /
  `seatLostAction`; those in turn use `gameTurn.ts` (`armTurn`, the AFK timer and bot turns),
  `roundOver.ts` (`handleRoundOver`) and `dealRound.ts` (the shared fresh-round reset used by
  both the first deal and a rematch). See §3 for how `applyOrForward` reaches the process that
  owns the room.
- **`public/sw.js`**, sent by `server/http/serviceWorker.ts` and started by `lib/device/serviceWorker.web.ts`,
  is what opens the web app with no network: ADR-0030.
- **`components/GameTable.tsx`** + the table's pure model (`seatLayout.ts`,
  `tableLayout.ts`, `impact.ts`, `passes.ts`, `turnTimerUi.ts`, `tableFrame.ts`, `tableA11y.ts` — all
  JSX-free) +
  **`components/table/`** are the single presentational table. `GameTable.tsx` assembles it
  and owns the interaction; `components/table/` holds the pieces it draws, one file per
  concern — `seats.tsx` (the opponent slots), `pile.tsx` (the played pile and the card
  flight), `hand.tsx` (the viewer's card row) and `chrome.tsx` (the vignette, the billboard,
  the banners and the shared table styles); `components/useTableFeedback.ts` answers a state
  change with a sound, a haptic or a wobble. `app/game.tsx` (offline) and
  `app/(online)/game.tsx` (online) are thin adapters — see §6.

- **`lib/` is client code, except for the modules `server/` and `shared/` import.** That set is
  not a list anyone maintains: `tests/server/serverLoadable.test.ts` derives it by scanning the
  server's own imports — `import type` included — and loads each under plain Node, so it is
  whatever the imports say it is today. **A module in that set may import only other modules in
  it and third-party packages with no React Native dependency** — everything else in `lib/`
  reaches `react-native`, `expo-*` or AsyncStorage and breaks `npm run server:build`. Adding a
  `lib/` import to a server file therefore enlists that module and everything it imports; the
  test is where you find out.
- **`locales/en.ts`, `it.ts` and `sq.ts`** back every `t()` call (components/CLAUDE.md's
  translation-coverage rule); `DEFAULT_LOCALE` and every fallback in `lib/i18n.ts` resolve to
  English. `shared/catalogs.ts` holds all three; on web `metro.config.js` answers with
  `shared/catalogs.web.ts`, which has English and downloads another when it is chosen, so a client
  reads a string through `translate` and never through `catalogs`.

## 2. Data flow

**Offline:** `GameContext` holds a `GameState` produced by `lib/game/gameEngine.ts` in memory.
User actions call context methods that call the engine directly and set new state. The
whole match — engine state, scoreboard, and the seat setup the next
round is dealt from — is written to AsyncStorage on every change (`lib/offlineSave.ts`),
so a kill mid-round is resumable from the home screen. The write goes through a two-slot
store (`lib/durableSlot.ts`, wired in `lib/saveSlots.ts`, shared with the settings
document): serialized, coalesced behind any in-flight write, and rotating the previous
save into a backup slot a torn primary falls back to. A change storage refuses is told to
the player once per run of failures, and play goes on. A save is resumed only at the current
stored version (`OFFLINE_SAVE_VERSION`); an older or unreadable one is discarded and the
player is told, and a newer one is refused and kept for the build that wrote it.
`active_games` rows differ in one way: an older one is upgraded before it is read
(`ENVELOPE_UPGRADES`, `shared/persistedEnvelope.ts`, ADR-0032).

**Online:** `OnlineGameContext` holds a `GameState` it only ever receives from the server
via socket events (`game:state`, `game:round_over`, …). User actions call context methods
that `emit` an intent to the server. The server is the only writer of `GameState`
(server/CLAUDE.md's authority rule) — it runs the intent through `lib/game/gameEngine.ts`,
mutates state, persists it (`active_games` table), and emits a copy to every seat with each
player's own hand and opponents' hands stripped before emit.

**`playedRanks` on the broadcast state.** A 15-slot tally, indexed by `getRankStrength`, of
how many cards of each rank have been played this round. `processPlay` writes it and every
fresh deal resets it, so the one funnel both the online and offline paths already share keeps
it correct in both without a second implementation. It is public information — every seat
watched those cards land — so `sanitizeStateForPlayer` passes it through untouched, and it
holds ranks only, never card identities. It is the bots' whole memory: without it no bot at
any difficulty could know a 2 or a joker was already gone.

The field is **optional**, because `GameState` is persisted as jsonb and a round in flight
across a deploy rehydrates without it. A bot reading an absent tally must play exactly as it
did before the tally existed. It is an additive protocol change; older clients ignore it.

At two seats the twenty-six undealt cards are never played and never in a bot's hand, so they
read as still outstanding. That makes the bot slightly more cautious than a perfect counter
and never over-confident, which is the safe direction — do not "fix" it by tracking the
excluded cards, which would put cards nobody has seen into a broadcast field.

## 3. Socket lifecycle and the ticket auth model

When a change touches the socket, table ownership, disconnect and rejoin, or a broadcast:
`docs/engineering/ARCHITECTURE-ONLINE.md` §3.

## 4. Persistence

When a change touches a table, what a row holds, or a round's results:
`docs/engineering/ARCHITECTURE-ONLINE.md` §4.

## 5. State management

React Context, one provider per concern:

| Context | Owns |
|---|---|
| `AuthContext` | Session user, and the account state machine: login/logout/register, rename, change password, add email, `refreshUser` |
| `GameContext` | Offline `GameState`, the standings and exchange-announcement state; calls `lib/game/gameEngine.ts` directly |
| `OnlineGameContext` | Online `GameState` as received from the server, plus the room, the turn clock, match/rematch/end-match vote state, disconnected seats and spectator mode, and the socket intents. Screens read it through the six slices in `context/onlineGameHooks.ts`, not directly — `tests/ui-rules/contextSlices.test.ts` pins that |
| `SocketContext` | The socket singleton lifecycle, friend presence events, invites |
| `SettingsContext` | Sound, haptics, motion, and the card back / table felt |
| `NotificationContext` | Queue-based banner notifications; sits above `SocketContext` — both `SocketContext` and `OnlineGameContext` call `useNotification()` |

`@tanstack/react-query` handles request/response REST data (friends list, auth checks) —
it does not touch socket or game state.

## 6. The presentational-table refactor

`app/game.tsx` (offline) and `app/(online)/game.tsx` (online) used to independently
implement nearly-identical table rendering, layout and animation. That has been
collapsed:

- **`components/seatLayout.ts`**, **`tableLayout.ts`**, **`impact.ts`**, **`passes.ts`**,
  **`turnTimerUi.ts`**, **`tableFrame.ts`**, **`tableA11y.ts`** — the table's pure model, one file per concern
  (#956). Each is JSX-free with relative runtime imports, so `node --test` can load it
  (`docs/agents/checks.md`, "Node's TypeScript loader"). A module under `components/table/`
  that keeps to the same shape is node-loadable whatever its neighbours are, which is how a
  number reached only from a `.tsx` — or from a `.ts` that imports through `@/` at runtime —
  is tested.
  `seatLayout` holds the layout constants and the seating/opponent-position math;
  `tableLayout` every place on the table, built once per window by GameTable; `impact` what a
  landing earns; `passes` the turn key and the seats that passed; `table/throws` where a throw
  starts; `table/exchangeModel` the exchange-state reads, its legs, the hand's arrival and its chip
  and pile note;
  `turnTimerUi` whether passing is open and the turn clock; `lib/table/stagedPlay.ts` the play-button
  label, which is the engine's `SelectionRefusal` or `"play"`; `tableFrame` the
  safe-area/rail arithmetic; `tableA11y` the screen-reader description and
  what each move announces; `table/tableKeys` what each key does. `table/throws`
  takes `seatDirection` from `seatLayout`; the reverse must never happen.
- **`components/GameTable.tsx`** — the one presentational table. It takes a `GameState`, a
  `viewerSeat`, and a small set of slots (`turnTimer`, `exchangeAnnouncement`,
  `disconnectedSeats`, `railExtra`, `banners`, `overlays`) through which the
  offline and online adapters inject exactly what differs between them (a local bot turn loop and
  its response timer offline; server acknowledgement,
  reactions, and connection-loss banners online). It contains no `isOnline &&` branching.
- **`components/table/`** — the table's own components, grouped by what they draw:
  `seats.tsx`, `pile.tsx`, `hand.tsx` and `chrome.tsx`. `GameTable.tsx` is their only
  screen-level consumer, and three `tests/native/` cases mount `seats.tsx` and `hand.tsx`
  directly.
- **`components/useTableFeedback.ts`** — the shared values, the effects that answer a state
  change with a sound, a haptic or a wobble, and the animated styles they drive. A landing's
  pixels react to the flight's `LandingSignal` on its contact frame, and its sounds and state
  read `landsAt` from `components/table/tableTimeline.ts`.
- **`app/game.tsx`** and **`app/(online)/game.tsx`** are now thin adapters: each maps its
  own state source onto `GameTableProps`.

Both adapters call out, in a comment at the top of their component, the hook-order guard
CLAUDE.md's invariants list states — the fix for a bug that was live until this refactor
landed.

- **Notice** — anything the table tells a player in words on a plate of its own: the turn pill,
  a seat's PASSO, the combination, the connection notes, who starts, a refusal. A notice has a
  *kind* (which surface it is), a *shape* in the lantern mockup's vocabulary — `pill`, `chip` (the
  mockup's mark), `float`, `panel` — and a *tone* (`neutral`, `lit`, `urgent`, `ok`, `bad`, `solid`, `gold`)
  its shape must be able to paint. A notice is painted by `components/table/TableNotice.tsx` from
  `NoticePalette` in `lib/tokens.ts` once it has moved there: the HUD combination pill, the turn
  pill, who starts, the seat marks and the pile's marks (the combination, the trick winner, the
  exchange label), the table's one float (the viewer's own pass, a refused play, a server error)
  and the hand row's lines (waiting for the others, an empty hand) have; the rest move in #1259
  plan 5's later tasks. Its kinds, their geometry in mockup pixels and their timings
  are `components/table/noticeModel.ts`, and each kind's gallery is
  `components/table/notices/gallery.tsx`. Not a notice: the banners over the app
  (`NotificationBanner`), which are news about the app rather than about the table.

### 6a. What offline and online share below the table

The presentational table unified what the two modes *draw*. The modules below unify what
they *decide*, so a rule cannot hold in one mode and not the other:

- **`lib/game/autoMove.ts`** — called by `server/` and by `context/GameContext.tsx`
  (CLAUDE.md's bot-move invariant: one chooser, both callers), over `lib/game/bot.ts`, which owns
  every bot decision: the play (`botChoosePlay` over a `botView`) and the giveback. An exchange no
  seat can satisfy has no valve; no deal makes one, and both restores refuse it through
  `parseGameState` (`shared/gameStateSchema.ts`), the one parse a stored engine state passes.
- **`lib/game/matchState.ts`** — `MatchVerdict` and `celebratesViewer()`, which decides whether a
  win cue is the viewer's; the `game:round_over` shape it reports (`RoundOverPayload`, `ScoreLine`)
  is `shared/protocol.ts`'s `roundOverSchema`, which the client parses whole. A
  winner travels as an **engine player id** (`player_N`), never a username or a seat index
  (server/CLAUDE.md's rule). `matchWinnerIds` may be empty on a match that
  *is* over — a client rejoining a finished table never receives the event — so
  `celebratesViewer()` takes an ordered candidate list and passes over any id naming no seat.
- **`lib/game/standings.ts`**, **`lib/placement.ts`**, **`lib/timeline/exchangeTimeline.ts`** — scoring
  order, placement colours and labels, and the ceremony's own clock (`exchangeAnnounceMs`).
- **The endings, on the table.** A round ends in the score pill's payoff
  (`lib/timeline/roundEnding.ts`): offline it deals the next one, online the pill holds open with the
  next-round vote at its foot until the deal arrives. A match ends with the pill growing into the
  result board over the dimmed table (`lib/timeline/matchEnding.ts`, `components/table/matchBoard.tsx`),
  with Home and New match; online, New match is the rematch vote. There is no result route.
- **`server/game/tableBroadcasts.ts`** — every `game:match_state` and `game:vote_state` broadcast, so the
  vote total is derived once rather than at each call site.

`lib/game/` holds the rules, the bots, the match flow and pure derivations only: every runtime
import there resolves inside it (`tests/tooling/libGameBoundary.test.ts`). The motion timelines
live in `lib/timeline/`. A module here that the server bundles (`autoMove`, `matchState`,
`standings`, `dealTimeline`, `exchangeTimeline`) imports with a relative path and an explicit
`.ts`, and touches nothing from `react-native`. `lib/placement.ts` is client-only; the HTTP DTOs
both sides read live in `shared/http.ts`.

## 7. Seams reviewed and kept

Each was proposed for consolidation, researched and refused; read the entry before proposing it again.

- **Account recovery** — the register / verify-email / add-email / resend-verification /
  request-password-reset / reset-password state machine. Its authoritative shape (states,
  transitions, the enumeration-safety and race-condition invariants) is `docs/adr/0007-account-recovery-email-verification-and-password-reset.md`,
  whose six boxes are cited by number from every handler in `server/http/routes/auth.ts`. A future review proposing to consolidate this flow into
  an "owning module" should read that spec first — the state machine is already consolidated,
  just not as code, and each route's await-vs-fire-and-forget timing relative to `res.json()`
  is a deliberate per-route timing-oracle defense, not duplication. `POST /api/auth/add-email` sets an
  account's address and also replaces one not verified yet, voiding the code sent before; a verified
  address answers 409 `EMAIL_ALREADY_VERIFIED`.

  Its **client** half is five screens that each run their own request block. That is not the same
  finding and was reviewed separately on 2026-09-10: the blocks rhyme but differ in the busy flag
  they set, the success action they take (`setStep`, `router.replace`, `refreshUser`, a cache
  invalidation, a notification) and the surface the error lands on, so a shared hook would take
  five callbacks and save nothing. `app/auth.tsx` and `components/screens/RecoverScreen.tsx` additionally carry #897's
  enumeration-safety behaviour on their success paths, which must survive any change to them.

- **The online table's surface** — the fields a screen reads from `OnlineGameContext`, exposed
  as the six slices in `context/onlineGameHooks.ts` (connection, room, table, turn clock, match,
  exchange). The slices are the seam, and `tests/ui-rules/contextSlices.test.ts` pins both that they
  partition the surface exclusively and that nothing outside four files reaches past them.

  A review proposing to extract a pure `reduce(state, event)` module from the provider should stop:
  it was researched on 2026-09-10 and rejected. Fourteen of the roughly twenty socket handlers
  interleave side effects — a socket `ack`, three refs read at event time, `AsyncStorage` writes,
  `queryClient.invalidateQueries`, a retry timer that emits — so a reducer would have to carry an
  effect queue out. The listener effect's dependency array was measured at the same time and is
  entirely stable, with twenty `on` and twenty matching `off`: there is no listener churn and no
  leak to fix. What was real is #961, one context per slice.

- **Feedback master state** — the enabled/volume globals in `lib/device/feedback.ts`, driven by three
  setters from `context/SettingsContext.tsx`. The music pair became one setter, because a volume of 0
  stops the track. A review proposing to collapse the setters behind one
  `applyFeedbackSettings(settings)` entry point should not: each effect has its own dependency for a
  reason, the haptics one is gated on `readFinished` because `lib/device/feedback.ts` preloads its key at
  module init, and a single entry point would fire every setter whenever any one value changed.
