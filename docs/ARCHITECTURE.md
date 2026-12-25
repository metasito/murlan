# Murlan — Architecture

> **Scope of this file:** how the system is built — layers, data flow, socket lifecycle,
> auth, persistence, state management, and the presentational-table refactor. It does not
> cover game rules (`docs/GAME-RULES.md`), scope/decisions (`docs/BRIEF.md`), outstanding work
> (GitHub Issues, `metasito/murlan`), or deploy mechanics (`docs/DEPLOY-RUNBOOK.md`).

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
  Jokers) is dealt in full every round — see `docs/GAME-RULES.md` §3. There is no reduced-deck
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
so a kill mid-round is resumable from the home screen. A save from an older app version is
resumed if its stored version is at least `OLDEST_OFFLINE_SAVE_VERSION`, read by the shape that
version was written in; an older or newer one is discarded and the player is told. `active_games`
rows are read on the same policy (`OLDEST_GAME_SCHEMA_VERSION`, `shared/persistedEnvelope.ts`).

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

**Connection:** `lib/socket.ts` owns a singleton `Map<userId, Socket>` — `SocketContext` is
the only place that creates or tears down a socket. Nothing else is allowed to call `io()`.

**Auth handshake — ticket model (`server/socket/ticket.ts`, `server/http/routes/auth.ts`,
`server/socket/socket.ts`):**
1. The client calls `POST /api/auth/socket-ticket` (behind `requireAuth`, so it needs a
   live session cookie) and receives a short-lived, single-use HMAC-signed ticket —
   `node:crypto` only, no new dependency.
2. On native, `lib/socket.ts` fetches a fresh ticket immediately before every connection
   attempt (including every reconnect, since tickets are single-use) and passes it as
   `auth: { ticket }`. Web mints none: its upgrade carries the session cookie, which the
   handshake reads first.
3. The server's connection middleware accepts only a valid session or a valid unconsumed
   ticket — the two paths server/CLAUDE.md's ticket-auth rule allows. Rejected connections get
   `next(new Error("Not authenticated"))`, or `AUTH_UNAVAILABLE` when the check itself failed.

**Single session per account:** a second connection for the same user evicts the first
rather than the two coexisting. The older socket receives `SESSION_REPLACED` over the
`socket:error` path and disconnects itself — `SocketProvider`'s retry loop
(`context/SocketContext.tsx`) would otherwise reconnect it and evict the new connection
right back. The evicted tab renders a terminal "opened elsewhere" state with a manual
reconnect action; it does not go silently dead, and it does not reconnect on its own. Going back to
the menu from it takes the online screens off the stack without the leave question
(`context/useSeatBackGuard.ts`): the other session holds the seat. Entering them again takes the
account back (`useResumeOnline`).

**Table ownership and forwarding (`server/game/gameOwnership.ts`, `server/game/tableRouter.ts`):** a live
game lives in one process's `activeGames` map, and more than one process may be running. A room
is owned by whichever process holds a Postgres **advisory session lock** keyed by
`ownershipKey(roomId)`. There is no lease and no heartbeat expiry, deliberately: a killed process
drops its Postgres connection and Postgres releases its locks, so ownership cannot outlive the
process holding it. A lock cannot stop a former owner's write already in flight, so the table's
`active_games` row carries an `owner_epoch`: the claim that puts the game in memory moves it to
an epoch from one sequence, so no two claims ever share one (`enterTable`), every row write and delete is made under it (`writeAsOwner`), and a write that
changes no row ends the table in that process with nothing more written. The claim also names
the owner in Redis, `table-owner:<roomId>` = `<instanceId>:<epoch>` (`server/store/tableOwners.ts`),
renewed by the ownership heartbeat so a crashed instance's records expire, and cleared at shutdown.
When the ownership heartbeat fails, the new connection ends the session it replaced before it
takes the locks again, so the process never loses a room to its own half-dead session (ADR-0014).

`applyOrForward` is the one door in:
1. If this process has the room in `activeGames`, it applies the action itself.
2. Otherwise it sends one message to the inbox of the instance `table-owner:<roomId>` names,
   carrying the action, its id and the asker's `instanceId`; that instance's
   `registerTableRouting` handler applies it and sends the outcome back to the asker's inbox, or
   answers `NOT_THIS_INSTANCE` when it does not hold the room. No other instance reads either
   message. A try waits 1.5 s, and there are two, 120 ms apart, so the whole wait stays under the
   client's 4 s per try.
3. With no owner record, no answer, or `NOT_THIS_INSTANCE`, it reads `pg_locks` for the room's
   lock: held by another session is `TABLE_UNREACHABLE`; free is `NO_LIVE_GAME` for a `forward`
   kind, and otherwise this process claims the lock, rehydrates the game from Postgres and
   becomes the owner. A lock that reads free while the owner the record names is still heard
   (its heartbeat within the grace) and still subscribed is not unowned: that owner may be
   between a dropped ownership connection and its reclaim. A killed owner loses its subscription
   at once, and one that died without a FIN stops being heard. An
   ask that could not be handed over at all (Redis down) is not tried again.

The owner remembers each applied intent for 120 s, up to 50,000 of them, so a re-sent intent is
answered from that record and never applied twice.

**A crashed owner's tables are woken by its absence:** its turn, bot, grace and vote-deadline
timers die with it, and a table whose players all sit on peers has nobody to act on it. The peer whose presence sweep
removes the dead instance from `instances` (`INSTANCE_TTL_MS` after its last beat, once
cluster-wide; `onInstanceGone` in `server/store/presence.ts`) wakes the orphans at once
(`wakeOrphans`): `resumeOrphanedTables` alone, never the finished-table sweep, which would dispose
a finished match whose players that same sweep had just read offline. It takes each
held-by-nobody table of a match still being played, mid-deal or between rounds, with a seat
online through the ordinary `resume` route: the claim, then a fresh epoch. A pass that leaves a
table stranded (presence did not answer, or a resume was refused, as while a lock an owner that
died without a FIN still holds) is run again on `WAKE_RETRY_MS`, about a minute in all, and then
left to the periodic sweep. An instance shutting down sweeps no peer (`quiesce`), so the wake
falls to one that stays. The same wake follows a left instance once `LEAVING_MS` has passed, for
a table its shutdown kept.
`tests/integration/crashedOwner.test.ts` kills an owner with every player on a peer.

**The finished-table sweep leaves a table between rounds to its vote deadline:** it shares the
wake's `matchStillPlayed` (`server/game/matchLedger.ts`) and spares such a table, its players
offline or not, only while that deadline is still pending (`sweepFinishedTables` in
`server/game/gamePersistence.ts`). One whose deadline passed without a deal is swept like a
finished match.

**The vote that closes the next-deal gate is not written before the deal (#2218):** a restored
table counts the votes its row holds and deals at once on a closed gate, but the closing vote
reaches the row only with the deal's own write, after every viewer is served
(`tests/server/publishOrder.test.ts`); any write of the tally ahead of the deal lands before those
serves, awaited or not. An owner dying between that vote and the deal's write — a room read and a
row write, tens of milliseconds — leaves a row without it. Between rounds the restored deadline
then vacates that voter unless they vote again; after a match there is no deadline, and the vote
simply has to be cast again. That window is accepted.

**Shutdown hands each table off (`server/game/tableHandOff.ts`, ADR-0014 decision 11):** before a
socket closes, a process on its way out stops applying the room's intents, lets its last write land,
releases the lock — keeping its owner record, so askers still reach it — and offers the room to a
live peer (`instances` with a live key, at random) by `XADD … NOMKSTREAM` to that peer's inbox, which
each instance keeps from boot to stop; a missing inbox means gone, and the next peer is tried. The
peer claims, moves the epoch, restores and arms the turn, and answers; every intent held meanwhile,
and every later one, goes to it. Nobody claiming within the 2 s budget is `TABLE_UNREACHABLE`,
never `NO_LIVE_GAME`. With no live peer the tables are kept to the end, as the next process restores
them. Only then does each socket get `server:draining` with a reconnect delay uniform over 0–10 s,
which the client's first reconnect waits out, and `io.close()` runs. Just before it the instance leaves presence (`leave()` in `server/store/presence.ts`), so a socket that close drops keeps its presence entry once `leave()`'s mark has landed (shutdown awaits it within `SHUTDOWN_BUDGET.leavePresence`; a socket dropped before then is cleared at once and gets the usual offline notice): its seats read it as gone at once, as any lost socket, while its friends still see it online (`shownOnline`) until a peer's sweep, which tells its friends it went offline only once the reconnect spread has passed (`LEAVING_MS`) and no reconnect elsewhere has replaced the entry, so a user coming back within the spread is never shown offline.

The forwarding instance does **not** re-broadcast. Broadcasts happen inside the owner's own
handler (`publishState`, `rt.out.room(roomId).emit(…)`) and reach every socket at that table
whichever instance holds each one, through addressed delivery (`server/socket/delivery.ts`).

**Bot-filled matches:** `room:start` with `fillWithBots` needs only one seated human. The
room screen already offers bot-fill and the match-length picker together, so a solo player
against bots plays a complete match to the target, the same as a full human table — not a
single round.

**A matchmade room says so:** `room:state` carries `autoStart`, the room's own `rooms.auto_start`
(`docs/GAME-RULES.md` § Decisions, "Who starts a matchmade table"), true for a room quick match
opened and false for one a host did. The client reads it, and never `visibility`, which a host may
rewrite: every seat of such a room is told that players are being looked for and that the match
starts by itself, and its host is offered neither the format, since the table deals the default,
nor the matchmaking switch. Bots and an early start stay offered, so a wait nobody joins still ends in a match.
The field is optional and came with protocol 32: an older bundle ignores it and keeps its host's
room, and a server that sends none reads as a hosted room. The countdown to that deal lives in one
process (`scheduleAutoStart`), so a restart loses it: the first player back at the full table arms it again.
Quick match offers first the rooms whose match can still count for the ladder, then its other rooms,
then the ones a player opened to anybody (`findQuickMatchCandidates`).

**The server says whom a match counts for:** `rankedFor` on `room:state` and `game:match_state` lists
the accounts the match counts for on the ladder (`server/game/ladderTerms.ts`). It is a list and not
one answer for the room, because at one table a player whose opponents are all their friends plays for
nothing while two strangers beside them do not. A lobby's is what a deal to the people in it
would count for, each open seat taken as a stranger still to be matched; once dealt it is the match's own terms.
The client shows it and derives nothing: the lobby's format pill, and the line in the rating's place on
the match board of a quick match that did not count. Only the host's choice of bots, which reaches the
server with `room:start`, changes the pill by itself. The field came with protocol 34; without it the
pill names the format alone.

**Disconnect → grace period → bot takeover (not abandonment):**
- On `disconnect`, unless the user has a socket back at this table (`rt.presence.isAtTable`;
  being online in the lobby or another room does not count), the server emits
  `game:player_disconnected` to the room, arms a fresh turn cycle so the table doesn't
  stall on the disconnected seat, and starts a `disconnectGraceMs()` (60s default) timer.
- If the same `userId` reconnects and emits `game:rejoin` before the timer fires, the timer
  is cleared and the seat is unaffected. The room is told with `game:player_reconnected` only of a
  player who was away: a client also asks for the table to catch up, from the socket that already
  holds the seat (`seated` on the `rejoin` action), and that is no return.
- **A table asked for is sent at once.** A socket has at most one unacknowledged `game:state` per
  table, later ones waiting behind it, and on any screen outside `(online)` nothing listens to
  acknowledge one. The state answering `game:rejoin` or `room:spectate` therefore takes the
  outstanding one's place (`asked`, `server/socket/delivery.ts`). The room screen a returning player crosses
  meanwhile says they are being taken to the table, for any room that is no longer `waiting`.
- A watcher holds no seat and no grace: their socket closing ends the watch, so the client repeats
  `room:spectate` on the next connect and goes back to the lobby when that is refused.
- If the grace period expires, `vacateSeat()` runs: the seat's player row is removed, the
  seat's `type` flips to `"bot"` so the engine's own bot plays it, and the room is told via
  `game:seat_bot_takeover` — **not** `game:player_left`, which is reserved for genuine
  game-over/abandonment so it doesn't eject the remaining humans from a game the server is
  actively keeping alive. If the vacancy leaves ≤1 human seated, the game really is
  unplayable and *that* is when `game:player_left` fires and the game is disposed.
- The seat keeps playing rather than ending the match, because a disconnect is far more
  often the network than a walkout and the server has no reliable way to tell the two
  apart. The takeover is not a one-time announcement: the seat carries a persistent bot
  marker (`SeatBadges` in `components/table/seats.tsx`) for the rest of the match, not just
  the four-second `game:notification` banner — a player who looks away has to be able to
  tell, on return, that the seat is no longer human.
- The end-match tally goes to the room with every published state (`serveState`,
  `server/game/gamePersistence.ts`) and when an instance takes the table over, so whatever clears it
  (a departure, a return, a deal, the match's end) needs no announcement of its own. A departure
  between rounds publishes no state: the next deal carries its tally, and no client offers the vote
  before it.
- `game:rejoin` failures reply `game:rejoin_failed`. The client leaves the room and returns
  to the lobby only on a verdict code (`rejoinEnds`, `shared/rejoin.ts`); any other code, and
  an ask left unanswered, is asked again on `rejoinRetryIn`, whose run lasts no longer than the
  grace the refusal names (`graceMs`, else `DISCONNECT_GRACE_MS`; ADR-0023), counted from its first
  ask: the client never learns when the server's grace began. A spent run, refused or unanswered, keeps the seat's
  handles and shows a notice that stays until it is pressed, and the press asks again. A seat
  reclaim in flight goes back to its reclaim button, and the press reclaims it.
- The results of a finished match hold a seat too, which a vote for another match needs, so a client
  showing its own asks on every reconnect. A verdict there takes nothing off the screen: there is no
  match to lose, and the results stay until the player leaves them.

**One account, one seat.** Every seat claim (create, join, quick match, a lobby rejoin, a reclaim)
settles it in its own transaction, under the account's row lock (`lockForOnlySeat`,
`server/store/roomStore.ts`), so two sockets or instances of one account take turns:
- A seat in another *waiting* room, or at a match that is over, is given up once the new one is
  certain, and that room is told as for a leave (`announceReleasedElsewhere`,
  `server/socket/socketTable.ts`). A refused claim costs nothing.
- A seat in a *running* match, between its rounds included, refuses the claim with
  `SEATED_ELSEWHERE`, whose `params` name that table, and so refuses `room:spectate`, which claims
  nothing. The client offers the way back or leaving
  it (`SeatElsewhereDialog`), the latter a `room:leave` naming the room. The table is asked
  first (`seatHeld`), so a row left behind by a match that is gone does not hold the account.
- A seat left in a running match is taken back by joining its room again, by code, link or invite:
  `room:join` of a room already dealt asks the table as `game:rejoin` does (`takeSeatBack`,
  `server/socket/seating.ts`), and an account that left no seat there is told the match has started.
- A client at a table or in a waiting room asks its player before it sends any of these
  (`takeTable`, `context/OnlineGameContext.tsx`), whatever opened the other room, and sends nothing
  on a no. A yes leaves a running match first; a waiting room is left to the server's own rule
  above, except for a watch, which claims no seat to give it up. A match that is over is not asked
  about. An invite that arrives at a table shows its banner and nothing else; pressing it accepts it,
  and it stays in the player's list until its join is sent.
- What is still on its way from a table the client left does not bring it back: its state, its room
  and its clock are dropped until the client asks for that table again (`isLeft`,
  `context/OnlineGameContext.tsx`). A table the server took away is not one it left.

**AFK (distinct from disconnect):** a connected-but-idle player gets a 30s-default
(`afkTimeoutMs()`) auto-pass/auto-play timer, re-armed on every turn transition: every move,
human or automated, lands through `tableMoves.ts` `commitMove`, which ends in `armTurn`, so it
can't be armed once and then silently stop covering later turns.

**The turn clock a table is told** is the time left, never the deadline: `game:state` and
`game:turn_deadline` carry `turnRemainingMs` (`turnDeadlineOf`, `server/game/gameTimers.ts`), and
the turn chip counts it down from the message's arrival (`TurnClock`, `shared/protocol.ts`).
A device's clock skew therefore never moves the chip, and it reaches zero no earlier than the
server's deadline. A state runs late by the time on the wire alone; a `game:turn_deadline` also by
any wait behind its room's seats read or a forward to another instance, which nothing takes off.
The owner measures a state's time left as it builds it, and each instance it passes through takes
off what the state waited there,
read on that instance's own clock (`leaving`, `server/socket/delivery.ts`), so a state
queued behind an unacknowledged one is not late by the wait, and no two hosts' clocks are
compared. `game:turn_deadline` carries the table's order as the last state built for it
(`tableOrderOf`, `server/game/gamePersistence.ts`). The client takes no clock from a state at or
below the deadline it holds, which was built before that deadline whenever it arrives, and no
deadline below the last state or deadline it took, nor one for a table it is not at (`reaches`,
`shared/stateOrder.ts`). It shows
whole seconds rounded up (`wholeSeconds`, `components/table/countdown.ts`). `turnDeadlineMs` rides
along as a reset key only. The next-round vote is told the same way (`voteDeadlineOf`):
`remainingMs`, with `deadlineMs` its reset key.

## 4. Persistence

- **`active_games`** (`shared/schema.ts`): one row per room, and four columns —
  `roomId` primary key, `updatedAt` (a column because `pruneAbandonedGames` filters on it
  in SQL), `ownerEpoch` (§3, table ownership), and `gameState`, the versioned envelope
  `PersistedEnvelope` (`shared/persistedEnvelope.ts`) specifies. Everything else rides inside that envelope: the
  hand itself, `roundFlags`, `dealFirstSeat`, the room's `joinCode` (duplicated
  from `rooms.code` so a cold-start rejoin can still draw the room screen once that row is
  gone — a code cannot be invented, and an unjoinable one on screen is worse than none), and
  a `match` object holding `playerMap`
  (keyed by seat, not compacted by array position — a compacted array previously
  reassigned a rejoining player to the wrong seat and the wrong hand), `scores`,
  `gameMode`, `matchTarget`, `matchLength`, `maxPlayers` and `isPublic`. One
  version stamp therefore governs the whole row; it previously covered `gameState` alone,
  so a bump refused a stale hand while happily rehydrating the stale scoreboard beside it.
  `persistGameState()` runs after every state-mutating move and does a full
  `onConflictDoUpdate` — mode, seats and scoreboard are all refreshed, not written once at
  game start.
  Rows are deleted by `disposeGame`, whose every caller walks the in-memory map — so a
  restart, which empties that map, orphans the row of any game that was live. The
  periodic sweeper therefore also prunes rows untouched for 24h. `updated_at` advances
  on every move, so a game being played is never a candidate.
- **`session`** (via `connect-pg-simple`): `server/store/schemaDdl.ts` creates it at boot with
  the same DDL the library ships (server/CLAUDE.md's session-table rule covers its config and
  lifecycle). Never dropped or recreated by app code — see `docs/DEPLOY-RUNBOOK.md`.
- **`round_replays`**: one row per finished round — `seats`, `moves` and `finishingOrder` as
  jsonb, plus `playerIds` for the containment filter both reads go through, so a player
  can only ever fetch a round they sat at. **No round is stored**: a move carries what was
  played and the counts that followed, never what anyone held. The live log
  (`OnlineGameState.moveLog`) rides the `active_games` envelope, so a round a restart
  interrupts keeps its replay. Written with the round's other results (below). Pruned by age
  (`REPLAY_RETENTION_DAYS`) by the periodic sweep (`server/game/retention.ts`) — a row belongs
  to up to four players, so a per-player cap could not delete one alone.
  It is also the one user-naming table with **no** cascading foreign key — a replay
  belongs to up to four players, so `deleteUser` erases the departing player from it
  by hand (id out of `player_ids`, name blanked in `seats`) and drops replays nobody
  is left to open. The blank name is deliberate: the row carries no wording, and the
  client renders its own localized label.
- **`user_ratings`**: one row per player per season, primary key `(user_id, season)`.
  The season is `YYYY-MM` **derived from the clock**, never written by a scheduled job:
  a reset that has to run on a host that sleeps is a reset that eventually does not.
  A new season is a new row seeded from half the previous one's distance to 1000, so
  last season stays readable. Written per round with the stats, for a match that counts
  (`server/game/ladderTerms.ts`): a free-for-all quick match dealt with a person in every seat, each
  but the opener seated by matchmaking. A seat taken by code, link or invite sets `rooms.joined_by_code`
  with the seat (`claimRoomSeat`), and nothing sets it back: no match dealt in that room counts from then on, whoever has left. Taking back
  a seat already held is no new join. A quick match cannot be hidden (`setVisibilityIntent`), so its
  opener has no way to wait for a chosen partner. Friends whom matchmaking seats together exchange no points
  (`ratingDeltas`). What a match counts for, its
  friendships included, is settled when it is dealt (`server/game/ladderTerms.ts`), kept in the
  envelope and copied into each pending round, so a restore, a retry or a friendship ended meanwhile
  rates it the same. A seat a bot takes over later changes nothing; a new match at the table is judged anew.
- **The rounds between two friends** (`GET /api/friends/:friendUserId/record`, `getRecordAgainst` in
  `server/game/stats.ts`) are counted from both players' `round_history` when a friend's row is
  tapped, never per row of the list. History names no match and no team side, so they are
  free-for-all rounds, and as far back as either history is kept.
- **A finished round's results** — stats, ratings, history, achievements and the replay —
  commit in one transaction (`server/game/roundResults.ts`), which also takes the round out of
  its row's `pendingResults`. A round whose commit failed stays in that list, and its row is
  not deleted until it lands (ADR-0014, decision 1).
- **`rooms` / `room_players` / `friends` / `users`**: relational state for lobby, matchmaking
  and the friends system, unrelated to in-hand game state.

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
landed (see §7).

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

## 7. Fixed bug: "Rendered fewer hooks than expected" in `OnlineGameScreen`

Before the refactor, `app/(online)/game.tsx` had a null-state early return followed by
roughly a dozen more hooks (`useMemo`, `useEffect`, `useAnimatedStyle`, …). Any transition
from a non-null `gameState` to `null` while the component stayed mounted — e.g. a failed
`game:rejoin` after a server restart — dropped the hook count between renders and crashed
with `Rendered fewer hooks than expected`.

Both `app/game.tsx` and `app/(online)/game.tsx` now hold the guard CLAUDE.md's invariants
list states; a change to either file that violates it reintroduces this exact crash.
