// server/game/tableHandlers.ts — what the instance that owns a table does when one
// of its players acts: the dispatcher, seat loss and rejoin. Moves, votes and a
// table's entry into memory each have their own module (tableMoves, tableVotes,
// tableLifecycle).
//
// These run on the owner, which is not necessarily where the player's socket
// is: everything they say goes to `rt.out.user(userId)` rather than to a
// socket object, exactly as `gameRoom.ts` describes. A `socket.emit` here would
// reach the player only when they happened to be connected to the instance
// that dealt.
//
// The socket's own work — joining a room, `socketRoomMap` — stays with the
// socket, in the handler families. The play and disconnect chains through these
// files: docs/engineering/ARCHITECTURE-ONLINE.md and docs/product/DISCONNECT-POLICY.md.
import type { TableRuntime } from "./tableRuntime.ts";
import { payload } from "../shared/payload.ts";
import { OK, refuse, type Outcome } from "../shared/refusal.ts";
import { armSeatAsking, asking, confirmedThere } from "./presenceAnswer.ts";
import { logger } from "../shared/logger.ts";
import { track } from "../shared/inFlight.ts";
import { gracesExpired } from "../shared/metrics.ts";
import { activeGames, isShuttingDown, seatName } from "./gameRoom.ts";
import type { OnlineGameState } from "./gameRoom.ts";
import { publishState, sendGameStateTo } from "./gamePersistence.ts";
import { armTurnIfIdle, vacateSeat } from "./gameTurn.ts";
import { disconnectGraceMs, clearDisconnectGrace, clearLobbyGrace, pending, seatKey } from "./gameTimers.ts";
import { seatOfUser } from "./onlineGameLogic.ts";
import { reclaim, vacatedSeatOf } from "./seatLedger.ts";
import { announceRejoin, announceReleasedElsewhere, armLobbyGrace, showTable } from "../socket/socketTable.ts";
import type { TableAction } from "./tableActions.ts";
import type { AwaySummary } from "../../shared/protocol.ts";
import { UNKNOWN_ACTION } from "./tableRouter.ts";
import { moveAction } from "./tableMoves.ts";
import { dealIfSeatLeftGateClosed, endMatchVoteAction, rematchVoteAction } from "./tableVotes.ts";
import { startMatchAction } from "./tableLifecycle.ts";

/** How many may watch one table at once. */
const MAX_SPECTATORS = 8;

/** By table, when the newest socket each player rejoined it with connected. */
const rejoinedWith = new WeakMap<OnlineGameState, Map<string, number>>();

async function rejoinAction(
  rt: TableRuntime,
  game: OnlineGameState,
  action: Extract<TableAction, { kind: "rejoin" }>
): Promise<Outcome> {
  const { roomId, userId } = action;
  let seat = seatOfUser(game.playerMap, userId);
  let away: AwaySummary | null = null;
  let returned = !action.seated;
  if (seat === null) {
    const vacated = vacatedSeatOf(game, userId);
    if (vacated !== null) {
      // A store that failed costs the record, as below, and not the seat.
      const claim = await rt.store.rooms.reclaimRoomSeat(roomId, userId, vacated).catch((err: unknown) => {
        logger.warn({ err, roomId, userId }, "reclaimRoomSeat failed");
        return null;
      });
      if (claim && !claim.ok) return refuse("SEATED_ELSEWHERE", { roomId: claim.room.id, roomCode: claim.room.code });
      if (claim) await announceReleasedElsewhere(rt, userId, claim.released);
      if (activeGames.get(roomId) !== game) return { ok: false, code: "NO_LIVE_GAME" };
      seat = seatOfUser(game.playerMap, userId);
    }
  }
  if (seat === null) {
    const reclaimed = reclaim(game, userId);
    if (reclaimed === null) {
      // Reachable only on a restored row that kept `releasedSeats` and lost the
      // seat entry: `seatLedger.ts` writes and clears the two together.
      const code = game.releasedSeats.has(userId) ? "SEAT_RELEASED" : "UNAUTHORIZED";
      return { ok: false, code };
    }
    ({ seat, away } = reclaimed);
    returned = true;
    // Every viewer's own `vacated` flag for this seat must flip false, and
    // the returning player's hand — still theirs; `vacateSeat` never touched
    // it — has to reach them. A normal reconnect skips this: the seat was
    // never vacated on the wire in the first place.
    void track(publishState(rt, game));
  }

  // The grace timer lives on whichever instance saw the socket go, and the
  // player may well have come back on another one. Clearing it here is what
  // makes the answer independent of that.
  if (action.connectedAt !== undefined) {
    const sockets = rejoinedWith.get(game) ?? new Map<string, number>();
    sockets.set(userId, Math.max(sockets.get(userId) ?? action.connectedAt, action.connectedAt));
    rejoinedWith.set(game, sockets);
  }
  if (clearDisconnectGrace(roomId, userId)) returned = true;
  if (returned) game.timedOut.delete(userId);
  clearLobbyGrace(roomId, userId);

  // Idempotent — an INSERT on every reconnect would pile up duplicate
  // room_players rows and corrupt the next rematch.
  await rt.store.rooms
    .upsertRoomPlayer(roomId, userId, seat)
    .catch((err: unknown) => logger.warn({ err, roomId, userId }, "upsertRoomPlayer failed"));

  await announceRejoin(rt, userId, roomId, game, { returned });
  if (away) rt.out.user(userId).emit("game:away_summary", away);
  logger.info({ userId, roomId }, "Player rejoined game");
  return OK;
}


/**
 * A seated player's socket went away, on whichever instance was holding it.
 *
 * The decision needs the game, so it is made here rather than where the socket
 * dropped: on the instance that held no copy of the table, the same code read
 * a round in progress as a waiting lobby and released the seat outright.
 */
async function seatLostAction(
  rt: TableRuntime,
  game: OnlineGameState,
  action: Extract<TableAction, { kind: "seatLost" }>
): Promise<Outcome> {
  const { roomId, userId } = action;
  // Every socket drops at a shutdown, and the next process restores this table
  // from active_games and arms the graces itself.
  if (isShuttingDown()) return OK;
  // Forwarded from another instance, this can land after the player's rejoin
  // has already cleared the graces it would arm, and before the new socket's
  // presence write says it is at the table. A socket that connected before the
  // one they rejoined with is stale; a newer one, seated without a rejoin, is not.
  // Two instances' clocks order this, as they order the session eviction
  // (`evictOlderSessions`), with the same skew.
  const rejoined = rejoinedWith.get(game)?.get(userId);
  if (action.connectedAt !== undefined && rejoined !== undefined && action.connectedAt < rejoined) return OK;
  // Only a socket back in this room counts: one elsewhere in the cluster
  // cannot play this seat.
  if (confirmedThere(await rt.presence.isAtTable(userId, roomId))) return OK;
  const seat = seatOfUser(game.playerMap, userId);
  if (seat === null) return { ok: false, code: "NOT_SEATED" };

  // A restore that found the seat empty armed it already, and the sweep's loss that woke it follows.
  if (!game.gameState.roundOver && pending("disconnect", seatKey(roomId, userId)) && !asking("disconnect", seatKey(roomId, userId))) return OK;
  const releasing = armSeatGrace(rt, game, roomId, userId, seat);
  return releasing ? releasing.then(() => OK) : OK;
}

/** Holds an absent player's seat for its grace, and hands it on when that runs out. */
export function armSeatGrace(
  rt: TableRuntime,
  game: OnlineGameState,
  roomId: string,
  userId: string,
  seat: number
): Promise<void> | void {
  const username = seatName(game, seat);

  if (game.gameState.roundOver) {
    // The lobby grace, not the disconnect one: a seat between rounds counts
    // towards the rematch gate, so the table cannot wait a full minute on it.
    // Its expiry also asks the right question — back in *this* room, not
    // merely back online.
    return armLobbyGrace(rt, roomId, userId);
  }

  const graceSeconds = Math.round(disconnectGraceMs() / 1000);
  rt.out.room(roomId).emit("game:player_disconnected", {
    userId,
    username,
    seatIndex: seat,
    ...payload("PLAYER_DISCONNECTED_GRACE", { username, seconds: graceSeconds }),
  });

  // A vacant seat must keep playing while we wait, or the table stalls for a
  // full minute on this player's turn.
  armTurnIfIdle(rt, roomId);

  // Asked of the cluster, not of this process: the instance that owns a
  // table need not be the one holding the player's socket. Back at this
  // table, not merely online: a socket in the lobby cannot play the seat.
  armSeatAsking("disconnect", seatKey(roomId, userId), disconnectGraceMs(), () => rt.presence.isAtTable(userId, roomId), {
    back: async () => {
      // The banner this grace raised comes down only as a rejoin's does.
      const kept = activeGames.get(roomId);
      if (kept && seatOfUser(kept.playerMap, userId) !== null) await announceRejoin(rt, userId, roomId, kept);
    },
    away: async () => {
      gracesExpired.inc({ grace: "disconnect" });

      await rt.store.rooms
        .releaseSeat(roomId, userId)
        .catch((err) =>
          logger.warn(
            { err, roomId, userId },
            "Failed to delete the room_players row after the disconnect grace expired — the seat stays counted as taken"
          )
        );
      await vacateSeat(rt, roomId, userId);
      // The round may well have ended inside the grace, which puts this seat
      // in the rematch tally it is now leaving.
      await dealIfSeatLeftGateClosed(rt, roomId);
      logger.info({ userId, username, roomId }, "Disconnect grace expired — seat handed to a bot");
    },
    failed: (err) => logger.error({ err, userId, roomId }, "Disconnect timeout handler failed"),
  });
}

/** Tells the players how many are watching them now. */
function tellWatched(rt: TableRuntime, game: OnlineGameState): void {
  for (const userId of Object.values(game.playerMap)) sendGameStateTo(rt, userId, game);
}

export async function applyTableAction(rt: TableRuntime, action: TableAction): Promise<Outcome> {
  if (action.kind === "startMatch") return startMatchAction(rt, action);

  const game = activeGames.get(action.roomId);
  if (!game) return { ok: false, code: "NO_LIVE_GAME" };

  switch (action.kind) {
    case "move":
      return moveAction(rt, game, action);
    case "reaction":
    case "phrase": {
      const seat = seatOfUser(game.playerMap, action.userId);
      if (seat === null) return { ok: false, code: "NOT_SEATED" };
      const room = rt.out.room(action.roomId);
      const from = { fromSeat: seat, userId: action.userId, username: seatName(game, seat) };
      if (action.kind === "phrase") room.emit("game:phrase", { phrase: action.phrase, ...from });
      else room.emit("game:reaction", { emoji: action.emoji, ...from });
      return OK;
    }
    case "rematchVote":
      return rematchVoteAction(rt, game, action);
    case "endMatchVote":
      return endMatchVoteAction(rt, game, action);
    case "rejoin":
      return rejoinAction(rt, game, action);
    case "spectate": {
      // After one ended by vote there is no next match to wait for.
      if (game.matchOver && game.endedByVote) return { ok: false, code: "GAME_NOT_FOUND" };
      // A seated player watching their own table would be handed the seatless
      // view and lose sight of their own hand.
      if (seatOfUser(game.playerMap, action.userId) !== null) {
        return { ok: false, code: "ALREADY_IN_ROOM" };
      }
      if (game.spectators.size >= MAX_SPECTATORS && !game.spectators.has(action.userId)) {
        return { ok: false, code: "SPECTATORS_FULL" };
      }
      const arrived = !game.spectators.has(action.userId);
      game.spectators.add(action.userId);
      if (arrived) tellWatched(rt, game);
      showTable(rt, action.userId, game);
      logger.info({ roomId: action.roomId, userId: action.userId }, "Spectator joined");
      return OK;
    }
    case "unspectate":
      if (game.spectators.delete(action.userId)) tellWatched(rt, game);
      return OK;
    case "seatLost":
      return seatLostAction(rt, game, action);
    case "seatHeld":
      // Asking may have restored the table, and nothing else would start its clock.
      armTurnIfIdle(rt, action.roomId);
      return seatOfUser(game.playerMap, action.userId) === null ? { ok: false, code: "NOT_SEATED" } : OK;
    case "resume":
      armTurnIfIdle(rt, action.roomId);
      return OK;
    case "vacate":
      // `rooms.status` reads "finished" between rounds too, so only the live
      // game knows whether the seat is still held. Removing the DB row alone
      // leaves it live — auto-playing the leaver's hand, or blocking the
      // rematch gate.
      return vacateSeat(rt, action.roomId, action.userId, { left: action.left, waits: action.waits }).then(
        () => dealIfSeatLeftGateClosed(rt, action.roomId)
      );
    default:
      action satisfies never;
      // A newer revision forwards kinds this one has never heard of.
      return UNKNOWN_ACTION;
  }
}
