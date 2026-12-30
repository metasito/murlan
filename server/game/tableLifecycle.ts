import type { TableRuntime } from "./tableRuntime.ts";
import { OK, refuse, type Outcome, type Refusal } from "../shared/refusal.ts";
import { confirmedThere, knownAway } from "./presenceAnswer.ts";
import { logger } from "../shared/logger.ts";
import { activeGames, isShuttingDown } from "./gameRoom.ts";
import { stopSpectatingEverywhere } from "../socket/seating.ts";
import { armVoteDeadline, noteUnreadableResults, settleRoundResults } from "./roundOver.ts";
import { clearRoomTimers, usersInLobbyGrace } from "./gameTimers.ts";
import { buildSeatRoster } from "./onlineGameLogic.ts";
import { fromEnvelope, newTable } from "./tableState.ts";
import { handleSeatRelease, retireRoomInvites, roomStatePayload, teamsSizeRefusal } from "../socket/socketTable.ts";
import { dealRound } from "./dealRound.ts";
import { ladderTermsOf } from "./ladderTerms.ts";
import { emitEndMatchVoteState } from "./tableBroadcasts.ts";
import type { TableAction } from "./tableActions.ts";
import type { RehydrateOutcome } from "./tableRouter.ts";
import { dealIfSeatLeftGateClosed, nextDealTallyStands, voteForNextDeal } from "./tableVotes.ts";
import { beginDeal, endDeal, isDealing, matchStillPlayed, settleLadder } from "./matchLedger.ts";
import { armSeatGrace } from "./tableHandlers.ts";
import { claimRoom, enterTable, ownsRoom, releaseRoom } from "./gameOwnership.ts";
import { inFlight, takingOver } from "./tableRouter.ts";
import { track } from "../shared/inFlight.ts";
import { tableTakeovers } from "../shared/metrics.ts";

/**
 * Puts a persisted game back in memory, for an instance that has just claimed
 * the room.
 *
 * `forUserId` is the player whose action triggered the takeover, and they must
 * hold a seat in the persisted roster, or a seat the row records them as having
 * vacated — a reclaim is the one case where the person entitled to the table is
 * absent from `playerMap` (docs/product/GAME-RULES.md § Decisions), and they may well be the first
 * to come back to it. Without that gate any authenticated account could name any
 * room id and pull that table into whichever instance it is connected to — where
 * `pruneStaleRooms` then skips it for holding a live game, and the sweeper only
 * disposes finished ones. `null` is the deal, which has no persisted roster to
 * check against and does its own host check.
 *
 * The one place besides `startMatch` that writes `activeGames`, and both run
 * under a claim — `tests/server/tableOwnership.test.ts` pins that there is no third.
 */
export async function rehydrateGame(
  rt: TableRuntime,
  roomId: string,
  forUserId: string | null
): Promise<RehydrateOutcome> {
  const entry = await enterTable(roomId);
  if (!entry.held) return "lost";
  const { row } = entry;
  if (!row) return "missing";

  const restored = fromEnvelope(row);
  if (!restored.ok && restored.newer) {
    // Mid-deploy, the revision that wrote this row is still serving it.
    logger.warn({ roomId, reason: restored.reason }, "Leaving a newer revision's persisted game alone");
    return "newer";
  }
  if (!restored.ok) {
    // Older than the upgrade chain reaches, or holding a value the restore
    // path would carry straight into the engine. Restoring it deals a silently
    // corrupt round rather than crashing, which is worse than refusing outright.
    logger.warn({ roomId, reason: restored.reason }, "Discarding unrestorable persisted game");
    // The claim stays: a deal may follow on this very room.
    await rt.writers.discardGame(roomId);
    return "unrestorable";
  }

  const { game } = restored;
  noteUnreadableResults(roomId, restored.unreadablePendingResults);
  const { playerMap } = game;
  if (
    forUserId !== null &&
    !Object.values(playerMap).includes(forUserId) &&
    ![...game.vacatedSeats.values()].some((who) => who.userId === forUserId)
  ) {
    return "not_seated";
  }
  if (game.pendingResults.length > 0) {
    // The round the table stands on announces itself once its results commit.
    if (game.gameState.roundOver) game.roundOverDue = game.pendingResults.at(-1)?.round;
    await settleRoundResults(rt, game);
  }
  activeGames.set(roomId, game);
  // The last owner may have died between a vote changing here and the room hearing of it.
  emitEndMatchVoteState(rt.out.room(roomId), game);
  tableTakeovers.inc();
  logger.info({ roomId }, "Took over a table from active_games");
  if (game.gameState.roundOver) {
    // Not a grace: it vacates connected players too, so it needs no presence.
    if (!game.matchOver) armVoteDeadline(rt, roomId);
    // The row can hold a tally that had closed the gate when its owner went. A deal that throws
    // must not fail the restore: the table is live by now, and its votes stand for the deadline,
    // or after a match for the next vote, to deal on.
    await dealIfSeatLeftGateClosed(rt, roomId).catch((err: unknown) =>
      logger.error({ err, roomId }, "The restored table's voted deal failed; its votes stand for the next gate check")
    );
  }

  // The graces their disconnects armed died with the process that held them.
  const presence = await rt.presence.tablePresence(roomId, Object.values(playerMap));
  // A between-hands grace's expiry sees only this process's sockets, so a
  // grace armed on a guess releases players seated through another instance.
  if (!presence) return "restored";
  const back = game.gameState.roundOver ? presence.atTable : presence.online;
  for (const [seat, userId] of Object.entries(playerMap)) {
    if (userId === forUserId || confirmedThere(back.get(userId))) continue;
    await armSeatGrace(rt, game, roomId, userId, Number(seat));
  }
  return "restored";
}

export async function startMatchAction(
  rt: TableRuntime,
  action: Extract<TableAction, { kind: "startMatch" }>
): Promise<Outcome> {
  const { roomId, userId, fillWithBots, botPersonality, matchLength } = action;

  const room = await rt.store.rooms.getRoomById(roomId);
  if (!room || room.hostUserId !== userId) return { ok: false, code: "NOT_THE_HOST" };

  // A live in-memory game is the authority on whether this room may deal:
  // `rooms.status` reads "finished" between the rounds of a running match as
  // well as after the last one, and it is written a moment *after* game:over
  // reaches the clients, so it is stale exactly when a between-rounds start
  // arrives.
  const previous = activeGames.get(roomId);

  if (previous) {
    if (!previous.matchOver) {
      // The next round of a running match is game:rematch_vote's job. Dealing
      // it here would deal without an exchange phase, and would let the
      // payload's matchLength rewrite the format of a match that is already
      // being scored.
      return refuse("MATCH_IN_PROGRESS");
    }
    if (isDealing(previous)) return refuse("MATCH_IN_PROGRESS");

    // A finished match releases every player's commitment, so the next one is
    // a new agreement: it needs the whole table ready, not the host alone.
    // Same ready set as game:rematch_vote, and the same abstention — a seat
    // with no playerMap entry (a bot, or a human who left) has nobody who can
    // answer and is not counted.
    if (!voteForNextDeal(rt, previous, userId)) return refuse("NEW_MATCH_NOT_READY");
  } else if (room.status !== "waiting" && room.status !== "finished") {
    // No game in memory or on disk: the room row is all there is, and a room
    // mid-game there is one a restart stranded, not one to deal into.
    return { ok: false, code: "ROOM_NOT_WAITING" };
  }

  // A seat inside its grace is held for someone who is not here. Dealing them
  // a hand gives the table a player who cannot play it and whom no disconnect
  // can ever hand to a bot, because their disconnect already happened. Release
  // the seat instead; they can rejoin the next lobby. The grace is this
  // process's timer, armed by a sweep too, so the cluster is asked as the
  // grace's own expiry asks: a player back in the room through another
  // instance never cleared it here.
  const inGrace = new Set(usersInLobbyGrace(roomId));
  // The finished match's tally, discarded before any seat leaves: releasing one
  // lowers the rematch gate, and a stale full count would deal that match one
  // more round underneath the new one being dealt here.
  if (previous) beginDeal(previous);
  try {
    if (inGrace.size > 0) {
      const seated = await rt.store.rooms.getRoomPlayers(room.id);
      for (const p of seated.filter((p) => inGrace.has(p.userId))) {
        if (!knownAway(await rt.presence.isAtTable(p.userId, roomId))) continue;
        await handleSeatRelease(rt, roomId, p.userId, { source: "disconnect" });
      }
    }

    // Engine seat index is the position in this roster, sorted by seat, and
    // playerMap is keyed the same way. Bot seats are left out of playerMap,
    // which armTurn already reads as "drive this seat with the bot".
    const rosterOf = (seated: { seatIndex: number; userId: string; user: { username: string } }[]) =>
      buildSeatRoster(
        seated.map((p) => ({ seatIndex: p.seatIndex, userId: p.userId, username: p.user.username })),
        room.maxPlayers,
        { fillWithBots, botPersonality }
      );
    const refusal = (seated: Parameters<typeof rosterOf>[0]): Refusal | null => {
      // With bots filling every empty seat, one seated human is enough — the
      // min-2 guard only matters for an all-human table.
      if (!fillWithBots && seated.length < 2) return refuse("MIN_PLAYERS_REQUIRED");
      if (seated.length < 1) return { ok: false, code: "MIN_PLAYERS_REQUIRED" };
      return teamsSizeRefusal(room.gameMode, rosterOf(seated).length);
    };

    const closed = await rt.store.rooms.closeForStart(roomId, userId, {
      liveMatch: previous !== undefined,
      renumber: !fillWithBots,
      admits: (seated) => refusal(seated) === null,
    });
    if (!closed.ok) {
      if (closed.reason === "refused") {
        return refusal(closed.roster) ?? { ok: false, code: "MIN_PLAYERS_REQUIRED" };
      }
      return { ok: false, code: closed.reason === "not_waiting" ? "ROOM_NOT_WAITING" : "NOT_THE_HOST" };
    }
    const players = closed.roster;

    clearRoomTimers(roomId);

    const roster = rosterOf(players);

    const newGame = newTable(room, roster, previous, matchLength);
    const { playerMap } = newGame;
    // `closeForStart` read this roster and closed the room in one transaction
    // under the rooms row lock, which every claim and release also takes: nobody
    // can be seated or unseated between the roster and this deal.
    // Not awaited: nothing below reads the rows, and the deal must not wait on it.
    void track(retireRoomInvites(rt, roomId, room.code).catch((err: unknown) =>
      logger.warn({ err, roomId }, "Failed to retire the invites of a room that started")
    ));
    activeGames.set(roomId, newGame);
    // Awaited: until a dealt-in player has left `spectators` on every instance,
    // the table they watched keeps sending its state to their user room.
    await Promise.all(Object.values(playerMap).map((uid) => stopSpectatingEverywhere(rt, uid))).catch((err: unknown) =>
      logger.warn({ err, roomId }, "Failed to stop a dealt-in player spectating")
    );
    // Last: a seat that goes to a bot during any wait before the deal must be seen.
    settleLadder(newGame, await ladderTermsOf(rt, closed.room, newGame));

    // The room hears that it started, before anyone is sent their cards.
    // `game:state` is addressed to one player and carries both facts at once —
    // here is your hand, and the lobby is over — so a player who misses theirs is
    // left on the room screen with no way back: the room id is only remembered
    // once a `room:state` says `in_progress`, and without it `game:rejoin` has
    // nothing to ask about. This is a room broadcast, so it does not depend on
    // resolving any one player.
    rt.out.room(roomId).emit("room:state", await roomStatePayload(rt.presence, closed.room, players, newGame));

    await dealRound(rt, newGame, newGame.gameState);
    logger.info(
      { roomId, playerCount: players.length, botCount: roster.length - players.length },
      "Game started"
    );
    return OK;
  } finally {
    // A start that refused leaves this table standing: its votes open again, and the
    // room is told the discarded ones are gone.
    if (previous) {
      endDeal(previous);
      if (activeGames.get(roomId) === previous) nextDealTallyStands(rt, previous);
    }
  }
}

const RESUMES_AT_ONCE = 100;

/**
 * Takes over every persisted table no instance holds while one of its seats is
 * online: the one wake for a table whose owner died on a turn no connected
 * player takes, run by the sweeper and as soon as presence finds an instance
 * gone. A table nobody is watching stays asleep. Resolves false when it may have left one
 * stranded: presence did not answer, a seat's answer was null, or a resume was refused.
 */
export async function resumeOrphanedTables(rt: TableRuntime): Promise<boolean> {
  if (isShuttingDown()) return true;
  const rows = await rt.store.games.listResumable();
  for (const row of rows) {
    if (!row.pending || activeGames.has(row.roomId) || ownsRoom(row.roomId) || takingOver(row.roomId)) continue;
    if (isShuttingDown()) return true;
    await settleOrphanedResults(rt, row.roomId);
  }
  const asleep = rows.filter((row) => matchStillPlayed(row) && !activeGames.has(row.roomId));
  if (asleep.length === 0) return true;
  const online = await rt.presence.onlineAmong([...new Set(asleep.flatMap((row) => row.userIds))]);
  if (!online) return false;
  let settled = true;
  const rest = asleep.values();
  // Each resume waits out a dead owner's silence (`askOwner`): one at a time, the last table would
  // stand still for that long times the tables ahead of it.
  const resumeNext = async () => {
    for (const row of rest) {
      if (activeGames.has(row.roomId) || isShuttingDown()) continue;
      const userId = row.userIds.find((id) => confirmedThere(online.get(id)));
      if (userId === undefined) {
        if (!row.userIds.every((id) => knownAway(online.get(id)))) settled = false;
        continue;
      }
      try {
        if (!(await rt.route({ kind: "resume", roomId: row.roomId, userId })).ok) settled = false;
      } catch (err) {
        // A throw here would end the pass with other resumes still running, and a retry over them.
        logger.error({ err, roomId: row.roomId }, "an orphaned table's resume failed");
        settled = false;
      }
    }
  };
  await Promise.all(Array.from({ length: RESUMES_AT_ONCE }, resumeNext));
  return settled;
}

/**
 * Commits a held-by-nobody table's pending rounds with no player present: claimed like any
 * owner (the lock, then a fresh epoch), applied under that epoch, and handed back. Registered in
 * `inFlight` so a takeover on this instance waits for it rather than restoring under it.
 */
async function settleOrphanedResults(rt: TableRuntime, roomId: string): Promise<void> {
  const span = (async () => {
    if (!(await claimRoom(roomId))) return;
    try {
      const entry = await enterTable(roomId);
      if (!entry.held || !entry.row) return;
      const restored = fromEnvelope(entry.row);
      if (!restored.ok) return;
      noteUnreadableResults(roomId, restored.unreadablePendingResults);
      if (restored.game.pendingResults.length === 0) return;
      const { failure } = await rt.writers.applyPendingResults(roomId, restored.game);
      if (failure !== undefined) {
        logger.error({ err: failure, roomId, entry: restored.game.pendingResults[0] }, "An ownerless table's results failed to commit");
      }
    } finally {
      if (!activeGames.has(roomId)) await releaseRoom(roomId);
    }
  })();
  inFlight.set(roomId, span);
  try {
    await span.catch((err: unknown) => logger.error({ err, roomId }, "Settling an ownerless table's results failed"));
  } finally {
    if (inFlight.get(roomId) === span) inFlight.delete(roomId);
  }
}
