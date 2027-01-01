import type { TableRuntime } from "./tableRuntime.ts";
import { emitVoteState } from "./tableBroadcasts.ts";
import { logger } from "../shared/logger.ts";
import { trackStep } from "../shared/usage.ts";
import { activeGames, seatName } from "./gameRoom.ts";
import { seatOfUser, walkoutWinners } from "./onlineGameLogic.ts";
import { vacate } from "./seatLedger.ts";
import { withdrawRematchVote } from "./matchLedger.ts";
import { payload } from "../shared/payload.ts";
import { holdBack } from "../store/presence.ts";
import { now } from "../http/clock.ts";
import type { OnlineGameState } from "./gameRoom.ts";
import {
  arm,
  pending,
  seatKey,
  afkTimeoutMs,
  botMoveDelayMs,
  clearAfkTimer,
  clearTurnTimers,
  leaveWaitMs,
  turnDeadlineOf,
} from "./gameTimers.ts";
import { closeTable, disposeGame, publishState, safeTimer, serveState, tableOrderOf } from "./gamePersistence.ts";
import { endMatchBetweenRounds, handleRoundOver, rateEmptiedMatch, voidAbandonedMatch } from "./roundOver.ts";
import { commitMove } from "./tableMoves.ts";
import { autoMoveForSeat } from "../../lib/game/autoMove.ts";
import { concedeRound, type GameState } from "../../lib/game/gameEngine.ts";
import { turnSchedule, type TurnSlot } from "../../lib/game/turnSchedule.ts";
import { gateMs } from "../../lib/timeline/turnGates.ts";
import { handCountOf } from "../../shared/protocol.ts";
import { CLOCK_CEILING_MS } from "../../shared/clock.ts";
import { track } from "../shared/inFlight.ts";
import { afkMoves, seatBotTakeovers } from "../shared/metrics.ts";

/**
 * Tells the table how long the acting seat has left. Sent on its own as well
 * as with the state, because the AFK window is re-armed on paths that change
 * no state at all — every rejoin and every disconnect — and a clock that ran
 * to zero while the server still held a full window reads as a frozen table.
 */
function emitTurnDeadline(rt: TableRuntime, roomId: string, game: OnlineGameState) {
  rt.out.room(roomId).emit("game:turn_deadline", { ...turnDeadlineOf(game.turnDeadlineMs), ...tableOrderOf(game) });
}

/**
 * How far into the gates the table already is: a re-arm later in the turn (a walkout, a reclaim,
 * a restart) waits out only what is left of them. A move with no stamp is timed from the re-arm.
 */
function elapsedSinceMove(state: GameState): number {
  const phase = state.exchangePhase;
  const at =
    state.lastMove.kind === "deal"
      ? state.dealtAt
      : state.lastMove.kind === "giveback" && phase?.kind === "settled"
        ? phase.settledAt
        : undefined;
  return at === undefined ? 0 : Math.max(0, now() - at);
}

/** A vacant seat is the bot's. */
function slotOf(game: OnlineGameState): TurnSlot | null {
  return turnSchedule(game.gameState, "online", (seat) => game.playerMap[seat] === undefined);
}

/**
 * The server's side of `turnSchedule`: called after every state change, so the
 * AFK chain never breaks and a vacant seat is always played. It clears only the
 * turn's own timers; a deal clears the room's others (`dealRound`).
 *
 * A caller about to publish the state arms first and passes `announce: false`:
 * the state then carries the deadline this sets, and is its only announcement.
 */
export function armTurn(rt: TableRuntime, roomId: string, announce = true) {
  const game = activeGames.get(roomId);
  if (!game) return;
  const told = () => {
    if (announce) emitTurnDeadline(rt, roomId, game);
  };

  clearTurnTimers(roomId);
  const slot = slotOf(game);
  if (!slot) {
    game.turnDeadlineMs = undefined;
    return;
  }

  const gatedMs = Math.max(
    0,
    gateMs(slot.gates, game.gameState.players.map(handCountOf), game.gameState.exchangePhase?.kind === "twoJokers") -
      elapsedSinceMove(game.gameState)
  );

  if (slot.bot) {
    game.turnDeadlineMs = undefined;
    const thinkMs = slot.thinkMs > 0 ? botMoveDelayMs(slot.thinkMs) : 0;
    arm("bot", roomId, gatedMs + thinkMs, () => safeTimer(rt, "botTurn", roomId, () => runBotTurn(rt, roomId)));
    told();
    return;
  }

  const userId = game.playerMap[slot.seat];
  if (!slot.timed || userId === undefined) {
    game.turnDeadlineMs = undefined;
    told();
    return;
  }
  const username = game.gameState.players[slot.seat]?.name ?? "";
  // The seat's clock counts this whole window, gate included, and draws no more digits than the ceiling's.
  const timeoutMs = Math.min(gatedMs + afkTimeoutMs(), CLOCK_CEILING_MS);
  game.turnDeadlineMs = now() + timeoutMs;
  startAfkTimer(rt, roomId, userId, username, timeoutMs);
  told();
}

/**
 * Arms the turn scheduler only if nothing is pending for the acting seat.
 * `armTurn` clears the turn's timers before arming, so calling it on every
 * rejoin would hand the acting seat a fresh AFK window each time — a player
 * could hold the table open indefinitely by rejoining in a loop.
 *
 * A table with no pending timer is armed unconditionally: that is what a game
 * rehydrated after a restart needs, since nothing else would ever arm one.
 */
export function armTurnIfIdle(rt: TableRuntime, roomId: string) {
  const game = activeGames.get(roomId);
  if (!game) return;

  if (pending("bot", roomId)) return emitTurnDeadline(rt, roomId, game);
  const slot = slotOf(game);
  const seatUserId = slot ? game.playerMap[slot.seat] : undefined;
  if (seatUserId !== undefined && pending("afk", seatKey(roomId, seatUserId))) {
    return emitTurnDeadline(rt, roomId, game);
  }

  armTurn(rt, roomId);
}

/** This process's tables only: a round another instance holds is not found. */
export function heldRoundFor(userId: string): { roomId: string; game: OnlineGameState } | null {
  for (const [roomId, game] of activeGames) {
    if (seatOfUser(game.playerMap, userId) !== null && !game.gameState.roundOver) return { roomId, game };
  }
  return null;
}

function runBotTurn(rt: TableRuntime, roomId: string) {
  const game = activeGames.get(roomId);
  const slot = game && slotOf(game);
  if (!game || !slot) return;
  const { seat } = slot;
  if (!slot.bot) {
    // The seat was reclaimed while the timer was pending.
    armTurn(rt, roomId);
    return;
  }

  // The takeover plays the round it happened on at minimum legal strength
  // (docs/product/GAME-RULES.md § Decisions) — the same "an AFK human should not be played well"
  // rule the turn timer already applies, kept until `dealRound` clears
  // `weakSeats` at the next deal, by which point the seat is honestly a bot's.
  const auto = autoMoveForSeat(game.gameState, seat, game.weakSeats.has(seat) ? "floor" : "bot");
  if (!auto) {
    logger.error({ roomId, seat }, "Vacant seat could not act — closing table");
    closeTable(rt, roomId, "GAME_INTERRUPTED_EMPTY_SEAT");
    return;
  }

  void track(commitMove(rt, game, auto));
}

/** What the seat was made to do, or null when nothing was played. */
function handleAutoPass(
  rt: TableRuntime,
  roomId: string,
  userId: string
): "exchange" | "move" | null {
  const game = activeGames.get(roomId);
  const slot = game && slotOf(game);
  if (!game || !slot) return null;
  const { seat } = slot;
  if (game.playerMap[seat] !== userId) return null;

  const auto = autoMoveForSeat(game.gameState, seat, "floor");
  if (!auto) return null;

  void track(commitMove(rt, game, auto));
  return auto.move.kind === "play" || auto.move.kind === "pass" ? "move" : "exchange";
}

/** A seat dealt in by the vote deadline whose first clock ran out: its player is not there after all. */
function endTrial(rt: TableRuntime, roomId: string, userId: string): void {
  void track(
    handSeatToBot(rt, roomId, userId, { playOn: true }).catch((err: unknown) =>
      logger.error({ err, roomId, userId }, "Handing over a seat dealt in by the vote deadline failed")
    )
  );
}

function startAfkTimer(
  rt: TableRuntime,
  roomId: string,
  userId: string,
  username: string,
  timeoutMs: number
) {
  arm("afk", seatKey(roomId, userId), timeoutMs, () => {
    safeTimer(rt, "afkAutoPass", roomId, () => {
      const game = activeGames.get(roomId);
      if (game?.carriedIn.has(userId) && seatOfUser(game.playerMap, userId) !== null) return endTrial(rt, roomId, userId);
      const timedOut = game?.timedOut;
      const acted = handleAutoPass(rt, roomId, userId);
      // Only announce when something actually happened, not on an early
      // return that did nothing.
      if (acted) {
        afkMoves.inc({ move: acted });
        const exchanged = acted === "exchange";
        // The room hears it once a run, and never of a seat it already sees offline; the player's own
        // table hears each, which is what tells it that its turn was taken.
        const news = !timedOut?.has(userId) && !pending("disconnect", seatKey(roomId, userId));
        timedOut?.add(userId);
        (news ? rt.out.room(roomId) : rt.out.user(userId)).emit("game:notification", {
          type: "afk",
          ...payload(exchanged ? "PLAYER_AFK_AUTO_EXCHANGE" : "PLAYER_AFK_AUTO_PASS", { username }),
        });
      }
    });
  });
}

// ─── Seat vacancy ─────────────────────────────────────────────────────────────

/**
 * Frees a seat whose player is gone for good — grace period expired, or an
 * explicit leave, either mid-round or at the results screen. A player who `left`
 * a match not yet decided ends it for the table (docs/product/GAME-RULES.md § Decisions);
 * any other seat goes to a bot and the round stays in play, so the seat must
 * be removed from `playerMap` *and* marked bot-controlled together, or the table
 * deadlocks as soon as the turn comes round to it.
 */
export async function vacateSeat(
  rt: TableRuntime,
  roomId: string,
  userId: string,
  {
    playOn = false,
    left = false,
    waits = false,
    together = [userId],
  }: {
    /** Whether one player left goes on against the bots mid-round, as between rounds, or the match is over. */
    playOn?: boolean;
    left?: boolean;
    /** The leaver asked for it, so it costs them a wait: not a crash, and not an account taken from the table. */
    waits?: boolean;
    /** Everyone whose seat goes at the same moment as this one: none of them outlasted another. */
    together?: readonly string[];
  } = {}
) {
  const game = activeGames.get(roomId);
  if (!game) return;
  game.carriedIn.delete(userId);

  withdrawRematchVote(game, userId);
  const seat = seatOfUser(game.playerMap, userId);
  if (seat === null) return;
  const username = seatName(game, seat);

  if (vacate(game, seat, { midHand: !game.gameState.roundOver }).abandoned) trackStep("game.abandoned", userId);
  clearAfkTimer(roomId, userId);

  const remaining = Object.keys(game.playerMap).length;
  // Only a leave that ended the match for somebody else costs a wait.
  // Never awaited: everything up to the end of the match is one turn of the loop, or a second leave comes between.
  if (waits && remaining > 0 && !game.matchOver) void track(holdBack(userId, leaveWaitMs()));
  const tellWalkout = () => {
    rt.out.room(roomId).emit("game:player_left", { userId, username, seatIndex: seat });
    rt.out.room(roomId).emit("game:notification", {
      type: "abandoned",
      ...payload("PLAYER_LEFT_ABANDONED", { username }),
    });
  };
  const winnersWith = (out: readonly string[]) =>
    walkoutWinners({ ...game, players: game.gameState.players }, game.gameState.gameMode, out);

  if (game.gameState.roundOver && left && remaining > 0 && !game.matchOver) {
    tellWalkout();
    await endMatchBetweenRounds(rt, roomId, game, winnersWith([]));
    disposeGame(rt, roomId);
    return;
  }

  if (game.gameState.roundOver) {
    // Between rounds the table is not interrupted — it is waiting to deal
    // again — so the leaver simply stops counting towards the rematch vote.
    // This must NOT be `game:player_left`: that event drives the client's
    // "Match interrupted" teardown, which would eject everyone still sitting
    // at a table the server is about to restart.
    announceBotTakeover(rt, roomId, userId, username, seat);
    emitVoteState(rt.out.room(roomId), game);
    // `seat_bot_takeover` above already told the table.
    if (remaining === 0) {
      const gone = new Set([...game.vacatedSeats.values()].map((s) => s.userId));
      rateEmptiedMatch(rt, game, together.filter((id) => gone.has(id)));
      return closeTable(rt, roomId, null);
    }
    seatBotTakeovers.inc();
    // The same write the mid-round tail makes. Nothing above this branch records an abandonment
    // a round there is none of, but `releasedSeats` and `vacatedSeats` were both
    // written, and a seat vacated between rounds is as reclaimable as one vacated
    // during one (docs/product/GAME-RULES.md § Decisions).
    void track(rt.writers.persistGameState(roomId, game));
    return;
  }

  if (left || remaining === 0 || (remaining === 1 && !playOn)) {
    tellWalkout();

    if (remaining === 0 && game.roundsPlayed === 0) {
      await voidAbandonedMatch(rt, roomId, game);
      disposeGame(rt, roomId);
      return;
    }

    // Recorded rather than discarded, or leaving would be a way out of a lost round: concedeRound
    // places every seat still holding cards behind the winner, the walkout last. No walkout is told when the
    // departing seat was the only human — the remaining bots then place among themselves, and
    // isContestedTable drops every write for such a table anyway.
    const out = [...game.gameState.finishingOrder];
    const winners = winnersWith(out);
    // A choice still owed went with the leaver: left open, every client draws it over the results.
    game.gameState = { ...concedeRound(game.gameState, winners[0]), exchangePhase: undefined };
    serveState(rt, game);
    // Sets rooms.status = "finished" and writes the row itself; the write is
    // awaited so the disposal below deletes a row that already exists.
    await handleRoundOver(rt, roomId, game, remaining > 0 ? { out, winners } : undefined, remaining > 0 ? undefined : [userId]);
    disposeGame(rt, roomId);
    return;
  }

  // The table survives with a bot in this seat — everyone else keeps
  // playing. This must NOT be `game:player_left`: that event drives the
  // client's "Match interrupted" teardown, which would eject every
  // remaining human from a game the server is still keeping alive.
  seatBotTakeovers.inc();
  announceBotTakeover(rt, roomId, userId, username, seat);

  armTurn(rt, roomId, false);
  void track(publishState(rt, game));
}

/** Takes a seat from a player who may still be connected, and its row with it. */
export async function handSeatToBot(
  rt: TableRuntime,
  roomId: string,
  userId: string,
  options?: { playOn?: boolean; together?: readonly string[] }
): Promise<void> {
  const game = activeGames.get(roomId);
  if (!game) return;
  await vacateSeat(rt, roomId, userId, options);
  const released = await rt.store.rooms.releaseSeat(roomId, userId).catch((err) => {
    logger.warn({ err, roomId, userId }, "Failed to delete the room_players row of a seat handed to a bot — it stays counted as taken");
    return null;
  });
  // A rejoin inside the release reclaims the seat and upserts before the delete commits.
  const reclaimed = seatOfUser(game.playerMap, userId);
  if (reclaimed === null) return;
  await rt.store.rooms
    .restoreSeat(roomId, userId, reclaimed, released?.wasHost ?? false)
    .catch((err: unknown) => logger.warn({ err, roomId, userId }, "Failed to restore a seat reclaimed during its release"));
}

function announceBotTakeover(rt: TableRuntime, roomId: string, userId: string, username: string, seat: number) {
  rt.out.room(roomId).emit("game:seat_bot_takeover", {
    userId,
    username,
    seatIndex: seat,
    ...payload("PLAYER_LEFT_BOT_TAKEOVER", { username }),
  });
}
