import type { TableRuntime } from "./tableRuntime.ts";
import { emitVoteState, emitEndMatchVoteState } from "./tableBroadcasts.ts";
import { payload } from "../shared/payload.ts";
import { OK, refuse, type Outcome } from "../shared/refusal.ts";
import { logger } from "../shared/logger.ts";
import { activeGames, seatedVoters, type OnlineGameState } from "./gameRoom.ts";
import { armVoteDeadline, endMatchByAgreement, rateEmptiedMatch } from "./roundOver.ts";
import { closeTable } from "./gamePersistence.ts";
import { handSeatToBot } from "./gameTurn.ts";
import { knownAway } from "./presenceAnswer.ts";
import { seatOfUser } from "./onlineGameLogic.ts";
import { castEndMatchVote } from "./seatLedger.ts";
import { castRematchVote, clearRematchVotes, isDealing, settleLadder, withdrawRematchVote } from "./matchLedger.ts";
import { dealFirstSeatFor, openingAfter, seatsOf, startRound } from "../../lib/game/gameEngine.ts";
import { dealRound } from "./dealRound.ts";
import { ladderTermsOf } from "./ladderTerms.ts";
import type { TableAction } from "./tableActions.ts";
import { track } from "../shared/inFlight.ts";

/**
 * Unanimous among the seats a human currently holds — a bot, or a seat whose
 * player left, has nobody who can answer and abstains. The one shape every
 * vote on this table's roster is counted in, so a second vote reuses this
 * rather than its own arithmetic.
 */
export function everySeatedVoted(votes: ReadonlySet<string>, game: OnlineGameState): boolean {
  return seatedVoters(game).every((userId) => votes.has(userId));
}

function rematchAnswered(game: OnlineGameState): boolean {
  return everySeatedVoted(game.rematchVotes, game);
}

/**
 * Writes the tally the table is left standing on to the row its next owner restores it from. A
 * vote that deals or ends the match is written by that deal or close instead, once it has been
 * served (`publishState`); the crash window that leaves is docs/engineering/ARCHITECTURE-ONLINE.md's, accepted.
 */
function standing(rt: TableRuntime, game: OnlineGameState): void {
  void track(rt.writers.persistGameState(game.roomId, game));
}

/** The next-deal tally as it now stands, told to the room and written. */
export function nextDealTallyStands(rt: TableRuntime, game: OnlineGameState): void {
  emitVoteState(rt.out.room(game.roomId), game);
  standing(rt, game);
}

/**
 * `userId`'s yes to the table's next deal (the next round, or after the match the next one),
 * counted only from a seat. True once every seated human has said it, for the caller to deal on.
 */
export function voteForNextDeal(rt: TableRuntime, game: OnlineGameState, userId: string): boolean {
  if (seatOfUser(game.playerMap, userId) !== null) castRematchVote(game, userId);
  if (!rematchAnswered(game)) {
    nextDealTallyStands(rt, game);
    return false;
  }
  emitVoteState(rt.out.room(game.roomId), game);
  return true;
}

/** A match ended by the vote is never rematched (docs/product/GAME-RULES.md § Decisions). */
function rematchRefused(game: OnlineGameState): boolean {
  return !!game.endedByVote;
}

/**
 * Deals the round the table has voted for, or says why it cannot and leaves
 * every vote where it was.
 *
 * `notifyUserId` is the vote that closed the gate. It is `null` when a seat
 * *leaving* closed it, and then a refusal is logged rather than shown: nobody
 * pressed anything, and the toast would land on whoever happened to be first
 * in `playerMap`.
 */
async function dealVotedRound(
  rt: TableRuntime,
  game: OnlineGameState,
  roomId: string,
  notifyUserId: string | null
): Promise<Outcome> {
  const decline = (code: "ROOM_NOT_FOUND" | "MIN_PLAYERS_REQUIRED"): Outcome => {
    // A room that is gone has no table to restore.
    if (code === "ROOM_NOT_FOUND") emitVoteState(rt.out.room(roomId), game);
    else nextDealTallyStands(rt, game);
    if (notifyUserId) return refuse(code);
    logger.warn({ roomId, code }, "The next round could not be dealt");
    return { ok: false, code };
  };

  // The database is read for the room's settings and nothing else: the next
  // round's seats are copied from the running game. `room_players` holds
  // humans only, so a roster rebuilt from it drops every bot seat and
  // renumbers whatever is left.
  const room = await rt.store.rooms.getRoomById(roomId);
  const ladder = room && game.matchOver ? await ladderTermsOf(rt, room, game) : game.ladder;
  // Every gate-closer reaches the reads above, so the first one back deals and
  // the rest find the votes it cleared.
  if (!game.gameState.roundOver || !rematchAnswered(game)) return OK;
  if (!room) return decline("ROOM_NOT_FOUND");

  const seats = game.gameState.players;
  if (seats.length < 2) return decline("MIN_PLAYERS_REQUIRED");

  // Cleared only once the next round is certain to be dealt. A vote discarded
  // on the way out of a bail-out can never be retried: the overlay would sit
  // below its own threshold with nothing left to press.
  clearRematchVotes(game);
  settleLadder(game, ladder);

  // `game.matchOver` still holds the just-ended round's own verdict here —
  // `dealRound` below is what flips it back via `rollMatchForward`.
  const nextFirstSeat = dealFirstSeatFor(game.matchOver, game.dealFirstSeat, seats.length);
  const newGameState = startRound(seatsOf(game.gameState), room.gameMode, {
    firstSeat: nextFirstSeat,
    opening: openingAfter(game.gameState),
  });
  game.dealFirstSeat = nextFirstSeat;

  // `game.playerMap` is deliberately left alone: seat i of the new state is
  // seat i of the old one, because `seatsOf` keeps the seat order. playerMap is
  // what sanitizeStateForPlayer reads to decide whose hand each viewer is sent,
  // so renumbering it here is how a player ends up holding someone else's cards.
  game.maxPlayers = room.maxPlayers;

  await dealRound(rt, game, newGameState);
  return OK;
}

export async function rematchVoteAction(
  rt: TableRuntime,
  game: OnlineGameState,
  action: Extract<TableAction, { kind: "rematchVote" }>
): Promise<Outcome> {
  const { roomId, userId, wants } = action;
  // A withdrawal that lands after the deal has nothing left to take back.
  if (!wants && (!game.gameState.roundOver || isDealing(game))) return OK;
  if (!game.gameState.roundOver || isDealing(game)) return { ok: false, code: "NO_LIVE_GAME" };
  if (seatOfUser(game.playerMap, userId) === null) return { ok: false, code: "NOT_SEATED" };
  // Pressed, either way: the player is there, whatever the deadline had to assume.
  game.carriedIn.delete(userId);

  if (!wants) {
    withdrawRematchVote(game, userId);
    nextDealTallyStands(rt, game);
    return OK;
  }

  // Nobody gets to restart it from the results screen after that.
  if (rematchRefused(game)) return refuse("REMATCH_DECLINED");

  if (!voteForNextDeal(rt, game, userId)) return OK;
  return dealVotedRound(rt, game, roomId, userId);
}

/**
 * The unanimous, penalty-free vote to end a match a seat has been vacated
 * from (docs/product/GAME-RULES.md § Decisions). Offered only once a seat has actually gone —
 * otherwise there is nothing for it to answer — and it carries only when
 * every seat a human still holds has voted; a bot or a vacated seat abstains,
 * the same shape `rematchAnswered` counts.
 */
export async function endMatchVoteAction(
  rt: TableRuntime,
  game: OnlineGameState,
  action: Extract<TableAction, { kind: "endMatchVote" }>
): Promise<Outcome> {
  const { roomId, userId, wants } = action;
  if (isDealing(game) || game.matchOver) return { ok: false, code: "NO_LIVE_GAME" };
  if (seatOfUser(game.playerMap, userId) === null) return { ok: false, code: "NOT_SEATED" };
  if (game.vacatedSeats.size === 0) return { ok: false, code: "NO_VACANCY_TO_END" };

  castEndMatchVote(game, userId, wants);
  emitEndMatchVoteState(rt.out.room(roomId), game);
  if (!wants || !everySeatedVoted(game.endMatchVotes, game)) {
    standing(rt, game);
    return OK;
  }

  rt.out.room(roomId).emit("game:notification", {
    type: "info",
    ...payload("MATCH_ENDED_BY_AGREEMENT"),
  });
  await endMatchByAgreement(rt, roomId, game);
  return OK;
}

/**
 * The gate again, after a seat has gone or the table was restored: it counts the votes standing
 * against the seats still there.
 */
export async function dealIfSeatLeftGateClosed(
  rt: TableRuntime,
  roomId: string
): Promise<Outcome> {
  const game = activeGames.get(roomId);
  if (!game || !game.gameState.roundOver || !rematchAnswered(game)) return OK;
  if (rematchRefused(game)) return OK;
  if (Object.keys(game.playerMap).length === 0) return OK;
  return dealVotedRound(rt, game, roomId, null);
}

/**
 * The next round deals without waiting for anyone else. A silent player who is at the table and
 * whose last turn was their own is dealt in, on the first turn's trial (`carriedIn`); any other goes
 * as a disconnect's grace expiry takes a seat.
 */
export async function expireVoteDeadline(rt: TableRuntime, roomId: string): Promise<void> {
  try {
    const game = activeGames.get(roomId);
    if (!game || !game.gameState.roundOver || game.matchOver || rematchRefused(game)) return;
    const silent = Object.values(game.playerMap).filter((userId) => !game.rematchVotes.has(userId));
    const away = new Set(
      (await Promise.all(silent.map(async (userId) => (knownAway(await rt.presence.isAtTable(userId, roomId)) ? [userId] : [])))).flat()
    );
    const live = activeGames.get(roomId) === game && game.gameState.roundOver && !isDealing(game);
    if (live && Object.values(game.playerMap).every((userId) => away.has(userId))) rateEmptiedMatch(rt, game);
    const carried: string[] = [];
    // Votes keep landing through every await, so each seat is judged again just before it goes.
    for (const userId of silent) {
      if (activeGames.get(roomId) !== game || !game.gameState.roundOver) break;
      if (game.rematchVotes.has(userId)) continue;
      if (!away.has(userId) && !game.timedOut.has(userId)) carried.push(userId);
      else await handSeatToBot(rt, roomId, userId);
    }
    if (activeGames.get(roomId) === game && game.gameState.roundOver && !isDealing(game)) {
      for (const userId of carried) {
        if (seatOfUser(game.playerMap, userId) === null || game.rematchVotes.has(userId)) continue;
        castRematchVote(game, userId);
        game.carriedIn.add(userId);
      }
    }
    const dealt = await dealIfSeatLeftGateClosed(rt, roomId);
    // No later try can deal a room that is gone.
    if (!dealt.ok && dealt.code === "ROOM_NOT_FOUND" && activeGames.get(roomId) === game) return closeTable(rt, roomId, "GAME_INTERRUPTED_SERVER_ERROR");
    logger.info({ roomId, silent, carried }, "Next-round vote deadline expired");
  } catch (err) {
    logger.error({ err, roomId }, "Vote deadline handler failed");
  }
  // Not dealt: the database failed, or a vote was withdrawn under the deal. Every seat left may have
  // voted already, so no vote, leave or other timer is due to deal this table.
  const game = activeGames.get(roomId);
  if (!game || !game.gameState.roundOver || isDealing(game) || game.matchOver || rematchRefused(game)) return;
  armVoteDeadline(rt, roomId);
  emitVoteState(rt.out.room(roomId), game);
}
