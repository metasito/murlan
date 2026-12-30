import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { resolveRoundEnd } from "../../server/game/onlineGameLogic.ts";
import { createDeck } from "../../lib/game/gameEngine.ts";
import { drawnTeamsMatch } from "../helpers/drawnTeamsMatch.ts";
import { finishedRound, seat } from "../support/game.ts";

type Rest = Partial<Omit<Parameters<typeof resolveRoundEnd>[0], "state">>;

const PEOPLE = { 0: "alice", 1: "bob", 2: "carl", 3: "dee" };
/** Seat 1 has no person: a bot drives it, and its points go to `bot:1`. */
const SEAT_ONE_EMPTY = { 0: "alice", 2: "carl", 3: "dee" };

/** A round the seats finished in `order` with `left[i]` cards still held at seat i; in teams, 0/2 are A and 1/3 are B. */
function endRound(left: number[], order: number[], rest: Rest = {}) {
  const gameMode = rest.gameMode ?? "free_for_all";
  const players = left.map((n, i) =>
    seat(i, createDeck().slice(0, n), gameMode === "teams" ? { team: i % 2 ? "B" : "A" } : {})
  );
  return resolveRoundEnd({
    state: finishedRound(players, order.map((i) => `p${i}`), { gameMode }),
    playerMap: PEOPLE,
    cumulativeScores: {},
    matchTarget: 21,
    matchLength: "match",
    gameMode,
    roundFlags: {},
    abandonedSeats: new Map(),
    ...rest,
  });
}

describe("resolveRoundEnd — free-for-all", () => {
  test("below target: keeps the same target, nobody wins yet", () => {
    const result = endRound([0, 3, 5, 8], [0, 1, 2, 3], { cumulativeScores: { alice: 5, bob: 2, carl: 1, dee: 0 } });

    // scoreRound awards 3/2/1/0 for 4 players — alice reaches 8, still under 21.
    assert.deepEqual(result.cumulativeScores, { alice: 8, bob: 4, carl: 2, dee: 0 });
    assert.equal(result.matchOver, false);
    assert.equal(result.matchTarget, 21);
    assert.deepEqual(result.matchWinners, []);
  });

  test("at target: the sole leader wins the match, and is the only one marked as having won it", () => {
    const result = endRound([0, 3, 5, 8], [0, 1, 2, 3], { cumulativeScores: { alice: 18, bob: 2, carl: 1, dee: 0 } });

    assert.equal(result.matchOver, true);
    assert.equal(result.isDraw, false);
    assert.deepEqual(result.matchWinners, ["alice"]);
    assert.deepEqual(result.winnerEngineIds, ["p0"]);
    assert.deepEqual(
      result.gameResults.map((r) => [r.userId, r.matchWon]),
      [["alice", true], ["bob", false], ["carl", false], ["dee", false]]
    );
  });

  test("two crossing the target at once escalates instead of ending", () => {
    const result = endRound([0, 0, 5, 8], [0, 1, 2, 3], { cumulativeScores: { alice: 19, bob: 19, carl: 1, dee: 0 } });

    assert.equal(result.matchOver, false);
    assert.equal(result.matchTarget, 31);
    assert.deepEqual(result.matchWinners, []);
  });

  test("a tie at the final target is reported as a draw", () => {
    // This round's +3 and +2 land both leaders on exactly the final target.
    const result = endRound([0, 0, 5, 8], [0, 1, 2, 3], {
      cumulativeScores: { alice: 48, bob: 49, carl: 1, dee: 0 },
      matchTarget: 51,
    });

    assert.deepEqual(result.cumulativeScores, { alice: 51, bob: 51, carl: 2, dee: 0 });
    assert.equal(result.matchOver, true);
    assert.equal(result.isDraw, true);
    assert.deepEqual(result.matchWinners.sort(), ["alice", "bob"]);
  });
});

describe("resolveRoundEnd — teams", () => {
  test("the pair's summed total decides the match, not either seat alone", () => {
    // Neither of A's members reaches 21 alone, but together they hold 22.
    const result = endRound([0, 3, 0, 8], [0, 2, 1, 3], {
      gameMode: "teams",
      cumulativeScores: { alice: 11, bob: 5, carl: 8, dee: 4 },
    });

    assert.equal(result.matchOver, true);
    assert.deepEqual(result.matchWinners.sort(), ["alice", "carl"]);
  });

  test("a drawn match is a win for nobody", () => {
    const result = drawnTeamsMatch();

    assert.equal(result.isDraw, true);
    assert.deepEqual(result.matchWinners.sort(), ["a1", "a2", "b1", "b2"]);
    assert.deepEqual(result.gameResults.map((r) => r.matchWon), [false, false, false, false]);
  });

  test("a drawn single round names no match winner among the drawing teams", () => {
    const result = endRound([0, 0, 0, 8], [0, 1, 3, 2], { gameMode: "teams", matchLength: "single" });

    assert.equal(result.isDraw, true);
    assert.ok(result.matchWinners.length > 0, "the drawing teams are the round's top teams");
    assert.deepEqual(result.gameResults.map((r) => r.matchWon), [false, false, false, false]);
  });
});

describe("resolveRoundEnd — gameResults shaping", () => {
  test("a vacated seat is scored under bot:<seat> and accumulates like any bot seat (#850 clause 4)", () => {
    const result = endRound([0, 3, 5, 8], [0, 1, 2, 3], { playerMap: SEAT_ONE_EMPTY });

    // docs/product/GAME-RULES.md § Decisions has a vacated seat's points join the
    // running total like a born-bot seat's do, so the standings sum to the
    // rounds played. It still cannot cross the target or be named the winner —
    // that is `winEligible`, not `cumulativeScores`.
    assert.equal(result.roundByKey["bot:1"], 2);
    assert.equal(result.cumulativeScores["bot:1"], 2);
  });

  test("#815: a straight duel's totals, a born-bot seat's among them, sum to rounds played across a run", () => {
    let cumulativeScores: Record<string, number> = {};
    const orders = [[0, 1], [0, 1], [1, 0], [1, 0]];
    for (const order of orders) {
      ({ cumulativeScores } = endRound([0, 3], order, {
        playerMap: { 0: "alice" },
        cumulativeScores,
        matchTarget: 7,
        botSeatsAtStart: new Set([1]),
      }));
    }

    assert.deepEqual(cumulativeScores, { alice: 2, "bot:1": 2 });
  });

  test("a seat vacated between rounds accumulates from the round it left, not before (#850 clause 4)", () => {
    // drita leaves between rounds: her seat drops out of playerMap, while
    // abandonedSeats and botSeatsAtStart are untouched, exactly as vacateSeat
    // leaves them. The bot now driving her seat wins round 2.
    const duel = { matchTarget: 7, botSeatsAtStart: new Set<number>() };
    const round1 = endRound([3, 0], [0, 1], { ...duel, playerMap: { 0: "alice", 1: "drita" } });
    const round2 = endRound([3, 0], [1, 0], {
      ...duel,
      playerMap: { 0: "alice" },
      cumulativeScores: round1.cumulativeScores,
    });

    assert.equal(round2.roundByKey["bot:1"], 1);
    const total = Object.values(round2.cumulativeScores).reduce((a, b) => a + b, 0);
    assert.equal(total, 2);
  });

  test("opponentsFinished counts the other seats that emptied their hand, not auto-assigned placements", () => {
    const finishedAround = (left: number[]) => endRound(left, [0, 1, 2, 3]).gameResults.map((r) => r.opponentsFinished);
    assert.deepEqual(finishedAround([0, 4, 6, 9]), [0, 1, 1, 1], "the round ended on seat 0; the rest are auto-ranked");
    assert.deepEqual(finishedAround([0, 0, 0, 4]), [2, 2, 2, 3]);
  });

  test("a round is recordable when people hold at least half the seats, one who walked out still counting", () => {
    const recordable = (playerMap: Record<number, string>, abandoned: [number, string][] = []) =>
      endRound([0, 3, 5, 8], [0, 1, 2, 3], { playerMap, abandonedSeats: new Map(abandoned) }).recordable;
    assert.equal(recordable({ 0: "alice" }), false);
    assert.equal(recordable({ 0: "alice", 1: "bob" }), true);
    assert.equal(recordable({ 0: "alice" }, [[1, "bob"]]), true);
  });

  test("a walkout is placed behind everyone who stayed, under the account that left, and every seat appears once", () => {
    const result = endRound([0, 4, 5, 6], [0, 1, 2, 3], {
      playerMap: SEAT_ONE_EMPTY,
      abandonedSeats: new Map([[1, "bob"]]),
    });

    assert.deepEqual(
      result.gameResults.map((r) => [r.userId, r.placement, r.abandoned]),
      [["alice", 1, false], ["carl", 2, false], ["dee", 3, false], ["bob", 4, true]]
    );
  });

  test("a walkout marks cut short whoever still held cards, not who had gone out", () => {
    const round = { playerMap: SEAT_ONE_EMPTY, abandonedSeats: new Map([[1, "bob"]]) };
    const cut = (rest: Rest) => endRound([0, 4, 5, 6], [0, 2, 3, 1], { ...round, ...rest }).gameResults.filter((r) => r.cutShort).map((r) => r.userId);
    assert.deepEqual(cut({ walkout: { out: ["p0"], winners: [0] } }), ["carl", "dee", "bob"]);
    assert.deepEqual(cut({}), []);
  });

  test("a bomb or joker is credited to the seat that played it, and to no other", () => {
    const result = endRound([0, 4, 5, 6], [0, 1, 2, 3], {
      roundFlags: { 1: { bomb: true, joker: false }, 2: { bomb: false, joker: true } },
    });

    assert.deepEqual(
      result.gameResults.map((r) => [r.userId, r.playedBomb, r.playedJoker]),
      [["alice", false, false], ["bob", true, false], ["carl", false, true], ["dee", false, false]]
    );
  });
});

describe("resolveRoundEnd — a vacated seat's win eligibility and frozen points (#850 clauses 4-5)", () => {
  const vacated = { playerMap: SEAT_ONE_EMPTY, botSeatsAtStart: new Set<number>() };

  test("a vacated seat's total can sit past the target without ending the match or naming it the winner", () => {
    const result = endRound([3, 0, 5, 8], [1, 0, 2, 3], {
      ...vacated,
      cumulativeScores: { alice: 4, carl: 2, dee: 1, "bot:1": 20 },
    });

    // The seat took the round and its total now sits at 23, past the 21
    // target — but a vacated seat is never win-eligible, so the match keeps
    // running rather than crowning it or the table it beat.
    assert.equal(result.cumulativeScores["bot:1"], 23);
    assert.equal(result.matchOver, false);
    assert.deepEqual(result.matchWinners, []);
  });

  test("a vacated seat's detailed row sums the departed player's frozen total and the bot's total since", () => {
    const result = endRound([3, 0, 5, 8], [1, 0, 2, 3], {
      ...vacated,
      cumulativeScores: { alice: 4, carl: 2, dee: 1, leftUser: 12, "bot:1": 20 },
      vacatedSeats: new Map([[1, { userId: "leftUser", username: "Ghost" }]]),
    });

    const row = result.detailed.find((r) => r.seatIndex === 1)!;
    assert.equal(row.userId, "leftUser");
    // 12 (leftUser's frozen pre-departure total) + 23 (bot:1's total this round).
    assert.equal(row.total, 35);
    assert.deepEqual(result.detailed.filter((r) => r.vacated).map((r) => r.seatIndex), [1]);
  });

  test("a vacated partner's frozen userId key counts toward its pair (frozenKeysOf)", () => {
    const over = (rest: Rest) =>
      endRound([0, 0, 0, 3], [0, 1, 2, 3], {
        gameMode: "teams",
        playerMap: { 0: "alice", 1: "bob", 3: "dee" },
        cumulativeScores: { alice: 11, bob: 5, carl: 11, dee: 4 },
        ...rest,
      }).matchOver;
    assert.equal(over({ vacatedSeats: new Map([[2, { userId: "carl", username: "Carl" }]]) }), true);
    assert.equal(over({}), false, "without the frozen key carl's 11 is lost");
  });
});
