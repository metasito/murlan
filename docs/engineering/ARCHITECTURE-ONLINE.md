# Murlan — Architecture: the online table

> The server half of `docs/engineering/ARCHITECTURE.md`, under the same section numbers: sockets, table
> ownership, disconnects and what is stored. The invariants are `server/CLAUDE.md`'s.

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

**Heartbeat:** the server pings each socket and closes one that does not answer, inside a turn
(`SOCKET_WIRE_OPTIONS`, `server/socket/socket.ts`; `docs/product/DISCONNECT-POLICY.md` §2).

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
row write, tens of milliseconds — leaves a row without it. Between rounds that voter
waits out the restored deadline unless they vote again; after a match there is no deadline, and the vote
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
(`docs/product/GAME-RULES.md` § Decisions, "Who starts a matchmade table"), true for a room quick match
opened and false for one a host did. The client reads it, and never `visibility`, which a host may
rewrite: every seat of such a room is told that players are being looked for and that the match
starts by itself, and its host is offered neither the format, since the table deals the default,
nor the search for players. Bots and an early start stay offered, so a wait nobody joins still ends in a match.
The field is optional and came with protocol 32: an older bundle ignores it and keeps its host's
room, and a server that sends none reads as a hosted room. The countdown to that deal lives in one
process (`scheduleAutoStart`), so a restart loses it: the first player back at the full table arms it again.
Quick match offers first the rooms whose match can still count for the ladder, then its other rooms,
then the ones a player opened to anybody (`findQuickMatchCandidates`).
A room is opened only when none is waiting: openings of one mode and size take turns on an advisory
lock (`openQuickMatch`, `server/store/roomStore.ts`), so players pressing together meet in one room.
Two quick matches can still both be short of players, when one was full as the other opened. Every
few seconds each instance moves its own players from the later into the earlier by the claim an
arrival makes (`mergeQuickMatches`, `server/socket/socketRooms.ts`; `room_players.moved_from` keeps the room left, which a device not told yet still names), and they are told by the
`room:state` of the room they are now in. Not moved: friends who met there by a code, a player who has
just invited somebody, and anybody blocked by a player in the other room.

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
  `room:spectate` on the next connect and goes back to the lobby when that is refused. The watched room's
  code is kept beside the seat's handles (`lib/tableHandles.ts`), so a page loaded again watches it again,
  without a word if the match is gone. A match is watched from its deal to its end, between rounds
  included: a watcher arriving is shown the table as a returning player is (`showTable`,
  `server/socket/socketTable.ts`), without the room or a hand, and has no vote in what is put to one. At most eight watch a table at once (`SPECTATORS_FULL`), and a block either way with a seated player answers `ROOM_NOT_FOUND`. A room whose first match has not begun answers `MATCH_NOT_STARTED`, and the client asks again every ten seconds until it is let in.
  `GET /api/friends` answers the code of a friend's running match as `watchCode`, but for a friend who refuses it, a table the reader
  sits at and one where a block stands between the reader and anybody seated (`friendsMatches`, `server/store/roomStore.ts`).
  Each player's own `game:state` says how many watch (`watchers`).
- If the grace period expires, `vacateSeat()` runs: the seat's player row is removed, the
  seat's `type` flips to `"bot"` so the engine's own bot plays it, and the room is told via
  `game:seat_bot_takeover` — **not** `game:player_left`, which is reserved for genuine
  game-over/abandonment so it doesn't eject the remaining humans from a game the server is
  actively keeping alive. If the vacancy leaves ≤1 human seated, the game really is
  unplayable and *that* is when `game:player_left` fires and the game is disposed.
- A `room:leave` at an undecided match is no disconnect (`left` on the `vacate` action): the table is
  told `game:player_left`, then `game:round_over` with the match over and its winner among those
  still seated (`walkoutWinners`, `server/game/onlineGameLogic.ts`), and the game is disposed.
- After a disconnect the seat keeps playing rather than ending the match, because that is far more
  often the network than a walkout. The takeover is not a one-time announcement: the seat carries a persistent bot
  marker (`SeatBadges` in `components/table/seats.tsx`) for the rest of the match, not just
  the four-second `game:notification` banner — a player who looks away has to be able to
  tell, on return, that the seat is no longer human.
- The end-match tally goes to the room ahead of every published state that has a vacated seat
  (`serveState`, `server/game/gamePersistence.ts`) and when an instance takes the table over, so
  whatever clears it (a departure, a return, a deal, the match's end) needs no announcement of its
  own. With no seat vacated no client offers the vote, and none is sent. A departure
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
- A seat a bot took in a running match is taken back by joining its room again, by code, link or invite:
  `room:join` of a room already dealt asks the table as `game:rejoin` does (`takeSeatBack`,
  `server/socket/seating.ts`), and an account that had no seat there is told the match has started.
- Every connecting device is told of the seat its account holds, if any (`seat:held`, from `heldSeat`,
  `server/store/roomStore.ts`): it keeps the handle, so home offers the way back to a table another
  device took. Presence says who in a waiting room is offline (`away` on `room:state`'s players).
- A client at a table or in a waiting room asks its player before it sends any of these
  (`takeTable`, `context/OnlineGameContext.tsx`), whatever opened the other room, and sends nothing
  on a no. A yes leaves a running match first; a waiting room is left to the server's own rule
  above, except for a watch, which claims no seat to give it up. A match that is over is not asked
  about. An invite that arrives at a table shows its banner and nothing else; pressing it accepts it,
  and it stays in the player's list until its join is sent.
- An invite is also pushed to a friend with no app in sight: none connected, or one that has said
  it is in the background (`socket:visibility`, `server/socket/friendships.ts`).
- What is still on its way from a table the client left does not bring it back: its state, its room
  and its clock are dropped until the client asks for that table again (`isLeft`,
  `context/OnlineGameContext.tsx`). A table the server took away is not one it left.

**AFK (distinct from disconnect):** a connected-but-idle player gets a 30s-default
(`afkTimeoutMs()`) auto-pass/auto-play timer, re-armed on every turn transition: every move,
human or automated, lands through `tableMoves.ts` `commitMove`, which ends in `armTurn`, so it
can't be armed once and then silently stop covering later turns. The player is told of each of
their turns that ran out; the room hears of the first in a run only, and of none while the seat is
shown offline.

**A card crosses as its id.** `packCards` (`shared/packedCards.ts`) packs a `game:state` as it is
rendered for its viewer, so the instance inbox carries the packed form too, and `gameStateSchema`
makes the cards whole where the client parses it, refusing an id no deck card has. Move intents
already name cards by id.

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
  `gameMode`, `matchTarget`, `matchLength` and `maxPlayers`. One
  version stamp therefore governs the whole row; it previously covered `gameState` alone,
  so a bump refused a stale hand while happily rehydrating the stale scoreboard beside it.
  `persistGameState()` runs after every state-mutating move and does a full
  `onConflictDoUpdate` — mode, seats and scoreboard are all refreshed, not written once at
  game start.
  Rows are deleted by `disposeGame`, whose every caller walks the in-memory map — so a
  restart, which empties that map, orphans the row of any game that was live. The
  periodic sweeper therefore also prunes rows untouched for 24h. `updated_at` advances
  on every move, so a game being played is never a candidate.
- **`session`** (via `connect-pg-simple`): a migration creates it (`migrations/`) with
  the same DDL the library ships (server/CLAUDE.md's session-table rule covers its config and
  lifecycle). Never dropped or recreated by app code — see `docs/operations/DEPLOY-RUNBOOK.md`.
- **`round_replays`**: one row per finished round — `seats`, `moves` and `finishingOrder` as
  jsonb. Both reads filter on `seats` containing the caller's id, so a player
  can only ever fetch a round they sat at. **No round is stored**: `moves` is the opening hand
  sizes, then the seat and card ids of each move (`StoredMoveLog`), never what anyone held; the
  counts after each move are re-derived. The live log
  (`OnlineGameState.moveLog`) rides the `active_games` envelope, so a round a restart
  interrupts keeps its replay. Written with the round's other results (below). Pruned by age
  (`REPLAY_RETENTION_DAYS`) by the periodic sweep (`server/game/retention.ts`) — a row belongs
  to up to four players, so a per-player cap could not delete one alone.
  It is also the one user-naming table with **no** cascading foreign key — a replay
  belongs to up to four players, so `deleteUser` erases the departing player from it
  by hand (id and name both out of `seats`) and drops replays nobody
  is left to open. The blank name is deliberate: the row carries no wording, and the
  client renders its own localized label.
- **`usage_daily`** (`server/shared/usage.ts`) and **`error_groups`** (`server/http/serverErrors.ts`)
  feed `/admin` alone and name no account: totals per step and UTC day, and one row per cause of a
  server error. **`error_group_users`** says which accounts a cause hit, where the log line named
  one: the account's deletion takes its rows and leaves the error. All are added up in memory and upserted every 10 s (`telemetryTally`), a failed
  write being kept for the next. None turns `synchronous_commit` off: at one commit per 10 s an
  instance there is nothing to gain.
- **`problem_mail`** (`server/http/problemMail.ts`): one row, what the last email to the administrators
  about errors, crashes and bug reports covered. It holds the hourly limit across instances and restarts.
- **`user_ratings`**: one row per player per season, primary key `(user_id, season)`.
  The season is `YYYY-MM` **derived from the clock**, never written by a scheduled job:
  a reset that has to run on a host that sleeps is a reset that eventually does not.
  A new season is a new row seeded from half the previous one's distance to 1000, so
  last season stays readable. Written once per match, as it ends and whichever way it ends
  (`ratedAtEnd`, `server/game/ladderTerms.ts`): with its last round's results, or by an entry of
  its own where no round is recorded. `rounds` counts matches since 2027. A match counts: a free-for-all quick match dealt with a person in every seat, each
  but the opener seated by matchmaking. A seat taken by code, link or invite sets `rooms.joined_by_code`
  with the seat (`claimRoomSeat`), and nothing sets it back: no match dealt in that room counts from then on, whoever has left. Taking back
  a seat already held is no new join. A quick match cannot be hidden (`setVisibilityIntent`), so its
  opener has no way to wait for a chosen partner. Friends whom matchmaking seats together exchange no points
  (`ratingDeltas`). What a match counts for, its
  friendships included, is settled when it is dealt, kept in the
  envelope and copied into the entry that ends it, so a restore, a retry or a friendship ended meanwhile
  rates it the same. A seat a bot takes over later changes nothing; a new match at the table is judged anew.
- **The rounds between two friends** (`GET /api/friends/:friendUserId/record`, `getRecordAgainst` in
  `server/game/stats.ts`) are counted from both players' `round_history` when a friend's row is
  tapped, never per row of the list. History names no match and no team side, so they are
  free-for-all rounds, and as far back as either history is kept.
- **A finished round's results** — stats, ratings, history, achievements and the replay —
  commit in one transaction (`server/game/roundResults.ts`), which also takes the round out of
  its row's `pendingResults`. A round whose commit failed stays in that list, and its row is
  not deleted until it lands (ADR-0014, decision 1). What it unlocked is dated at the round's own
  end and goes to each player alone (`game:achievements_unlocked`) once the commit lands, on a retry
  too; a commit whose answer was lost is read back by that date, and a rejoin before the next deal
  hears it again. A process killed between the commit and the message leaves it to the profile.
- **`rooms` / `room_players` / `friends` / `users`**: relational state for lobby, matchmaking
  and the friends system, unrelated to in-hand game state.
