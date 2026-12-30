import { seatName, type OnlineGameState } from "./gameRoom.ts";
import { scoreKeyForSeat } from "./onlineGameLogic.ts";
import { carrySeatScore } from "./matchLedger.ts";
import type { AwayMark, VacatedSeat } from "../../shared/persistedEnvelope.ts";
import type { AwaySummary } from "../../shared/protocol.ts";

/**
 * The only writer of a table's seat fields — `playerMap`, `vacatedSeats`,
 * `releasedSeats`, `abandonedSeats`, `weakSeats` and `endMatchVotes`, read-only
 * everywhere else (`tests/server/ledgerFields.types.test.ts`). It mutates state
 * and nothing else: emits, timers and persistence stay with the callers.
 */
interface SeatFields {
  playerMap: Record<number, string>;
  vacatedSeats: Map<number, VacatedSeat>;
  releasedSeats: Set<string>;
  abandonedSeats: Map<number, string>;
  weakSeats: Set<number>;
  endMatchVotes: Set<string>;
}

function seats(game: OnlineGameState): SeatFields {
  return game as unknown as SeatFields;
}

/**
 * Hands a seat whose player is gone for good to a bot. `midHand` is whether a
 * round is in play; walking out on one while still holding cards is an abandonment.
 */
export function vacate(
  game: OnlineGameState,
  seat: number,
  { midHand }: { midHand: boolean }
): { abandoned: boolean } {
  const userId = game.playerMap[seat];
  if (userId === undefined) return { abandoned: false };
  const seatPlayer = game.gameState.players[seat];

  // Out of `playerMap` and bot-controlled together, or the table deadlocks as
  // soon as the turn comes round to the seat.
  const ledger = seats(game);
  ledger.releasedSeats.add(userId);
  delete ledger.playerMap[seat];
  if (seatPlayer) seatPlayer.type = "bot";

  // Reclaimable by this account for the life of the match (docs/product/GAME-RULES.md
  // § Decisions), and where `seatTotal` finds the person's frozen total.
  ledger.vacatedSeats.set(seat, { userId, username: seatName(game, seat), away: awayMark(game, midHand) });
  // A roster change makes "is the table still the one everyone joined" new again.
  ledger.endMatchVotes.clear();

  const abandoned = midHand && seatPlayer?.finishPosition === undefined;
  if (abandoned) {
    ledger.abandonedSeats.set(seat, userId);
    // Minimum-strength play is scoped to this round; `clearForDeal` ends it.
    ledger.weakSeats.add(seat);
  }
  return { abandoned };
}

/** The seat `reclaim` would give `userId` back. */
export function vacatedSeatOf(game: OnlineGameState, userId: string): number | null {
  for (const [seat, vacated] of game.vacatedSeats) if (vacated.userId === userId) return seat;
  return null;
}

/**
 * Gives `userId` back the seat they vacated this match, carrying the points
 * the bot scored there onto their own key. Null when they vacated none.
 * `vacatedSeats` is the whole of the decision, so a match `endMatchByAgreement`
 * closed still hands the seat back while the table sits at its results screen.
 * `away` is what the bot did with the seat meanwhile, null when it did nothing.
 */
export function reclaim(
  game: OnlineGameState,
  userId: string
): { seat: number; away: AwaySummary | null } | null {
  const seat = vacatedSeatOf(game, userId);
  const vacated = seat === null ? undefined : game.vacatedSeats.get(seat);
  if (seat === null || vacated === undefined) return null;

  // Read before `playerMap` names the seat again, which changes its key.
  const botKey = scoreKeyForSeat(game.playerMap, seat);
  const ledger = seats(game);
  ledger.playerMap[seat] = userId;
  const carried = carrySeatScore(game, botKey, userId);
  const away = vacated.away && awaySince(game, seat, vacated.away, carried);
  ledger.vacatedSeats.delete(seat);
  ledger.releasedSeats.delete(userId);
  ledger.endMatchVotes.clear();
  const seatPlayer = game.gameState.players[seat];
  if (seatPlayer) seatPlayer.type = "human";
  return { seat, away };
}

function awayMark(game: OnlineGameState, midHand: boolean): AwayMark {
  return { rounds: game.roundsPlayed, moves: midHand ? (game.moveLog?.length ?? 0) : null };
}

function awaySince(game: OnlineGameState, seat: number, mark: AwayMark, points: number): AwaySummary | null {
  const rounds = game.roundsPlayed - mark.rounds;
  // Only a deal in play hands cards back; one the mark was taken in counts from the mark.
  const from = rounds === 0 && mark.moves !== null ? mark.moves : 0;
  const cards = game.gameState.roundOver
    ? 0
    : (game.moveLog ?? []).slice(from).reduce((n, move) => (move.seat === seat && move.combo ? n + move.combo.cards.length : n), 0);
  return rounds === 0 && points === 0 && cards === 0 ? null : { rounds, points, cards };
}

/**
 * A match rolled forward at the table starts counting its rounds and scores from zero, so every
 * vacancy's mark does too.
 */
export function restartAway(game: OnlineGameState): void {
  const { vacatedSeats } = seats(game);
  for (const [seat, vacated] of vacatedSeats) vacatedSeats.set(seat, { ...vacated, away: { rounds: 0, moves: null } });
}

/**
 * What a fresh deal ends: the last round's abandonments, its weak bots and any
 * end-match tally. Vacancies outlive the deal — a seat stays reclaimable until
 * the match ends.
 */
export function clearForDeal(game: OnlineGameState): void {
  const ledger = seats(game);
  ledger.abandonedSeats.clear();
  ledger.weakSeats.clear();
  ledger.endMatchVotes.clear();
}

/** A closed match has nothing left to end. */
export function clearEndMatchVotes(game: OnlineGameState): void {
  seats(game).endMatchVotes.clear();
}

export function castEndMatchVote(game: OnlineGameState, userId: string, wants: boolean): void {
  if (wants) seats(game).endMatchVotes.add(userId);
  else seats(game).endMatchVotes.delete(userId);
}
