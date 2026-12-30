import type { Emitter } from "./tableRuntime.ts";
import { seatedVoters, voteStateOf, type OnlineGameState } from "./gameRoom.ts";
import { seatTotal } from "./onlineGameLogic.ts";
import { rankedInMatch } from "./ladderTerms.ts";

/**
 * Cumulative match points keyed by engine player id — the identity `finishingOrder`,
 * the match winners and the `game:round_over` scoreboard are all stated in. Keying
 * it by display name collapsed two seats sharing one, silently.
 */
export function scoresByEngineId(game: OnlineGameState): Record<string, number> {
  const byId: Record<string, number> = {};
  game.gameState.players.forEach((p, seat) => {
    byId[p.id] = seatTotal(game.cumulativeScores, game.playerMap, game.vacatedSeats, seat);
  });
  return byId;
}

/** The framing of the round now running: what it is worth and where it stands. */
export function emitMatchState(to: Emitter, game: OnlineGameState) {
  to.emit("game:match_state", {
    target: game.matchTarget,
    length: game.matchLength,
    roundsPlayed: game.roundsPlayed,
    scores: scoresByEngineId(game),
    rankedFor: rankedInMatch(game),
  });
}

/**
 * Who has said yes to another round, out of how many can answer.
 *
 * `total` is the seated-seat count, which is what every gate on this vote
 * compares against: a bot, and a seat whose player left, hold no vote.
 */
export function emitVoteState(to: Emitter, game: OnlineGameState) {
  to.emit("game:vote_state", voteStateOf(game));
}

/**
 * Who has voted to end the match outright, out of how many can answer — the
 * same unanimity-among-seated-humans shape as `emitVoteState`, kept apart
 * because it answers a different question (docs/product/GAME-RULES.md § Decisions).
 */
export function emitEndMatchVoteState(to: Emitter, game: OnlineGameState) {
  to.emit("game:end_match_vote_state", {
    votes: Array.from(game.endMatchVotes),
    total: seatedVoters(game).length,
  });
}
