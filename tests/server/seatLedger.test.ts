import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  vacate,
  reclaim,
  clearForDeal,
  castEndMatchVote,
  restartAway,
} from "../../server/game/seatLedger.ts";
import { seatTotal } from "../../server/game/onlineGameLogic.ts";
import { applyRoundFold, rollForward } from "../../server/game/matchLedger.ts";
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import type { GameState, Player } from "../../lib/game/gameEngine.ts";
import type { ReplayMove } from "../../lib/game/replay.ts";
import type { VacatedSeat } from "../../shared/persistedEnvelope.ts";
import { aThreePlayed, card } from "../support/game.ts";

function player(id: string, name: string, type: Player["type"] = "human"): Player {
  return { id, name, hand: [], type };
}

function table(overrides: Partial<OnlineGameState> = {}): OnlineGameState {
  const gameState: GameState = {
    players: [player("p0", "Alice"), player("p1", "Drita"), player("p2", "Carl", "bot")],
    currentTurnIndex: 0,
    lastPlayedCombination: null,
    lastPlayedBy: -1,
    passCount: 0,
    gameMode: "free_for_all",
    roundOver: false,
    finishingOrder: [],
    openingCard: null,
    playedRanks: aThreePlayed(),
    lastMove: { seq: 0, kind: "deal" },
  };
  return onlineTable({
    roomId: "seat-ledger-room",
    gameState,
    playerMap: { 0: "u-alice", 1: "u-drita" },
    cumulativeScores: { "u-alice": 4, "u-drita": 7, "bot:2": 3 },
    ...overrides,
  });
}

describe("seat ledger", () => {
  test("a mid-hand vacate hands the seat to a weak bot and records the abandonment", () => {
    const game = table();
    castEndMatchVote(game, "u-alice", true);

    assert.deepEqual(vacate(game, 1, { midHand: true }), { abandoned:true });

    assert.equal(game.playerMap[1], undefined);
    assert.equal(game.gameState.players[1].type, "bot");
    assert.ok(game.releasedSeats.has("u-drita"));
    assert.deepEqual(game.vacatedSeats.get(1), { userId: "u-drita", username: "Drita", away: { rounds: 0, moves: 0 } });
    assert.equal(game.abandonedSeats.get(1), "u-drita");
    assert.ok(game.weakSeats.has(1));
    assert.equal(game.endMatchVotes.size, 0);
  });

  test("a seat vacated between hands, or after it went out, is no abandonment", () => {
    const between = table();
    assert.deepEqual(vacate(between, 1, { midHand: false }), { abandoned:false });
    assert.equal(between.abandonedSeats.size, 0);
    assert.equal(between.weakSeats.size, 0);
    assert.ok(between.vacatedSeats.has(1));

    const finished = table();
    finished.gameState.players[1].finishPosition = 1;
    assert.deepEqual(vacate(finished, 1, { midHand: true }), { abandoned:false });
    assert.equal(finished.abandonedSeats.size, 0);
    assert.equal(finished.weakSeats.size, 0);
  });

  test("vacate then reclaim gives the seat back with the bot's points carried over", () => {
    const game = table();
    vacate(game, 1, { midHand: true });
    // The bot plays on and scores under the seat's bot key.
    applyRoundFold(game, { cumulativeScores: { ...game.cumulativeScores, "bot:1": 5 }, matchTarget: 21, matchOver: false });
    assert.equal(seatTotal(game.cumulativeScores, game.playerMap, game.vacatedSeats, 1), 12);
    castEndMatchVote(game, "u-alice", true);

    assert.equal(reclaim(game, "u-drita")?.seat, 1);

    assert.equal(game.playerMap[1], "u-drita");
    assert.equal(game.gameState.players[1].type, "human");
    assert.equal(game.cumulativeScores["u-drita"], 12);
    assert.equal("bot:1" in game.cumulativeScores, false);
    assert.equal(game.cumulativeScores["bot:2"], 3);
    assert.equal(seatTotal(game.cumulativeScores, game.playerMap, game.vacatedSeats, 1), 12);
    assert.equal(game.vacatedSeats.size, 0);
    assert.equal(game.releasedSeats.has("u-drita"), false);
    assert.equal(game.endMatchVotes.size, 0);
  });

  test("reclaim answers null for an account with no vacated seat, touching nothing", () => {
    const game = table();
    vacate(game, 1, { midHand: false });
    const before = structuredClone(game.cumulativeScores);

    assert.equal(reclaim(game, "u-stranger"), null);
    assert.equal(reclaim(game, "u-alice"), null);
    assert.deepEqual(game.cumulativeScores, before);
    assert.ok(game.vacatedSeats.has(1));
  });

  test("clearForDeal ends the round's abandonments, weak bots and votes, but not the match's vacancies", () => {
    const game = table();
    vacate(game, 1, { midHand: true });
    castEndMatchVote(game, "u-alice", true);
    assert.equal(game.endMatchVotes.size, 1);

    clearForDeal(game);

    assert.equal(game.abandonedSeats.size, 0);
    assert.equal(game.weakSeats.size, 0);
    assert.equal(game.endMatchVotes.size, 0);
    assert.ok(game.vacatedSeats.has(1));
    assert.ok(game.releasedSeats.has("u-drita"));
    assert.equal(reclaim(game, "u-drita")?.seat, 1);
  });

  test("castEndMatchVote adds and withdraws a vote", () => {
    const game = table();
    castEndMatchVote(game, "u-alice", true);
    assert.deepEqual([...game.endMatchVotes], ["u-alice"]);
    castEndMatchVote(game, "u-alice", false);
    assert.equal(game.endMatchVotes.size, 0);
  });

  test("vacating a seat nobody holds changes nothing and is no abandonment", () => {
    const game = table();
    castEndMatchVote(game, "u-alice", true);

    assert.deepEqual(vacate(game, 2, { midHand: true }), { abandoned: false });

    assert.deepEqual(game.playerMap, { 0: "u-alice", 1: "u-drita" });
    assert.equal(game.vacatedSeats.size, 0);
    assert.equal(game.releasedSeats.size, 0);
    assert.equal(game.abandonedSeats.size, 0);
    assert.equal(game.weakSeats.size, 0);
    assert.deepEqual([...game.endMatchVotes], ["u-alice"], "no roster change, so the tally stands");
  });

  test("a seat the engine state has no player for is still vacated and reclaimed", () => {
    const game = table({ playerMap: { 0: "u-alice", 1: "u-drita", 5: "u-ghost" } });

    assert.deepEqual(vacate(game, 5, { midHand: true }), { abandoned: true });
    assert.equal(game.playerMap[5], undefined);
    assert.equal(game.abandonedSeats.get(5), "u-ghost");

    assert.equal(reclaim(game, "u-ghost")?.seat, 5);
    assert.equal(game.playerMap[5], "u-ghost");
    assert.equal(game.vacatedSeats.has(5), false);
  });
});

describe("what a reclaim tells the player about their time away", () => {
  const SUITS = ["hearts", "diamonds", "clubs", "spades"] as const;
  const play = (seat: number, count: number): ReplayMove => ({
    seat,
    combo: { type: "single", cards: SUITS.slice(0, count).map((suit) => card("7", suit)), strength: 0 },
    handCounts: [],
  });
  const pass = (seat: number): ReplayMove => ({ seat, combo: null, handCounts: [] });
  const fold = (game: OnlineGameState, botPoints: number) =>
    applyRoundFold(game, { cumulativeScores: { ...game.cumulativeScores, "bot:1": botPoints }, matchTarget: 21, matchOver: false });

  test("mid-deal, the cards the bot played from the hand handed back, and only those", () => {
    const game = table({ moveLog: [play(1, 2)] });
    vacate(game, 1, { midHand: true });
    game.moveLog!.push(play(1, 2), play(0, 3), pass(1), play(1, 1));

    assert.deepEqual(reclaim(game, "u-drita")?.away, { rounds: 0, points: 0, cards: 3 });
  });

  test("across a deal, the rounds decided, the bot's points, and the whole new deal's cards", () => {
    const game = table({ moveLog: [play(1, 2)] });
    vacate(game, 1, { midHand: true });
    fold(game, 5);
    game.moveLog = [play(1, 2), play(0, 1)];

    assert.deepEqual(reclaim(game, "u-drita")?.away, { rounds: 1, points: 5, cards: 2 });
  });

  test("a round decided without the bot scoring is told all the same", () => {
    const game = table({ moveLog: [] });
    vacate(game, 1, { midHand: true });
    fold(game, 0);
    game.gameState.roundOver = true;

    assert.deepEqual(reclaim(game, "u-drita")?.away, { rounds: 1, points: 0, cards: 0 });
  });

  test("at the results screen there is no hand to hand back, so no cards", () => {
    const game = table({ moveLog: [] });
    vacate(game, 1, { midHand: true });
    game.moveLog!.push(play(1, 4));
    fold(game, 2);
    game.gameState.roundOver = true;

    assert.deepEqual(reclaim(game, "u-drita")?.away, { rounds: 1, points: 2, cards: 0 });
  });

  test("a vacate between deals counts the next deal from its start", () => {
    const game = table({ moveLog: [play(1, 4), play(1, 3)] });
    game.gameState.roundOver = true;
    vacate(game, 1, { midHand: false });
    game.gameState.roundOver = false;
    game.moveLog = [play(1, 1)];

    assert.deepEqual(reclaim(game, "u-drita")?.away, { rounds: 0, points: 0, cards: 1 });
  });

  test("a deal with no move log reports no cards rather than guessing", () => {
    const game = table({ moveLog: null });
    vacate(game, 1, { midHand: true });
    fold(game, 3);

    assert.deepEqual(reclaim(game, "u-drita")?.away, { rounds: 1, points: 3, cards: 0 });
  });

  test("the mark takes whether a deal is in play from the vacate's own midHand", () => {
    const game = table({ moveLog: [play(1, 2)] });
    vacate(game, 1, { midHand: false });

    assert.deepEqual(game.vacatedSeats.get(1)?.away, { rounds: 0, moves: null });
  });

  test("nothing to tell when the bot neither played nor scored", () => {
    const game = table({ moveLog: [] });
    vacate(game, 1, { midHand: true });
    game.moveLog!.push(pass(1));

    assert.equal(reclaim(game, "u-drita")?.away, null);
  });

  test("a vacancy restored without a mark is still handed back, with nothing to report", () => {
    const game = table({ moveLog: [] });
    vacate(game, 1, { midHand: true });
    (game.vacatedSeats as Map<number, VacatedSeat>).set(1, { ...game.vacatedSeats.get(1)!, away: null });
    fold(game, 5);

    assert.deepEqual(reclaim(game, "u-drita"), { seat: 1, away: null });
    assert.equal(game.cumulativeScores["u-drita"], 12, "the bot's points are still carried over");
  });

  test("a match rolled forward while away counts the new match's rounds", () => {
    const game = table({ moveLog: [] });
    fold(game, 0);
    fold(game, 0);
    vacate(game, 1, { midHand: true });
    rollForward(game, 21);
    restartAway(game);
    fold(game, 4);
    game.gameState.roundOver = true;

    assert.deepEqual(reclaim(game, "u-drita")?.away, { rounds: 1, points: 4, cards: 0 });
  });
});
