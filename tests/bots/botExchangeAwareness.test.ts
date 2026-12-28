// tests/bots/botExchangeAwareness.test.ts — the exchange is shown to the whole
// table: the loser's former best crossing to the winner, the winner's giveback
// crossing to the loser, or both Jokers shown and kept. A bot gets exactly that
// public information — no more, no less — and a bot that ignores it can lead
// straight into a hand it knows can beat it (#907).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { botChoosePlay, knownOpponentExchangeCards, losesLeadToExchangeCard } from "../../lib/game/bot.ts";
import { buildCombination, getRankStrength, RANK_SLOTS } from "../../lib/game/gameEngine.ts";
import { autoMoveForSeat } from "../../lib/game/autoMove.ts";
import { card as c, seat as makePlayer, state as makeState, viewOf } from "../support/game.ts";
import type { ExchangePhase } from "../../lib/game/gameEngine.ts";

const exchange = (winnerIdx: number, loserIdx: number, cardFromLoser = c("4", "hearts")): ExchangePhase => ({
  kind: "settled",
  winnerIdx,
  loserIdx,
  cardFromLoser,
  cardToLoser: c("5", "spades"),
});

describe("knownOpponentExchangeCards", () => {
  const ids = (phase: ExchangePhase | undefined, seat: number, partner?: number) =>
    knownOpponentExchangeCards(phase, seat, partner).map((card) => card.id);

  test("the loser knows its former best, now the winner's — the giveback is its own hand", () => {
    assert.deepEqual(ids(exchange(0, 1, c("6", "clubs")), 1), ["6_clubs"]);
  });

  test("the winner knows the giveback, now the loser's — its former best is its own hand", () => {
    assert.deepEqual(ids(exchange(0, 1, c("6", "clubs")), 0), ["5_spades"]);
  });

  test("a bystander was shown both legs, so it knows both cards", () => {
    assert.deepEqual(ids(exchange(0, 1, c("6", "clubs")), 2), ["6_clubs", "5_spades"]);
  });

  test("an open phase has shown only the loser's card crossing", () => {
    const phase: ExchangePhase = { kind: "open", winnerIdx: 0, loserIdx: 1, cardFromLoser: c("6", "clubs") };
    assert.deepEqual(ids(phase, 2), ["6_clubs"]);
    assert.deepEqual(ids(phase, 0), []);
  });

  test("a one-way exchange gives nothing back, so only the taken card is known", () => {
    const phase: ExchangePhase = { kind: "settled", winnerIdx: 0, loserIdx: 1, cardFromLoser: c("6", "clubs") };
    assert.deepEqual(ids(phase, 2), ["6_clubs"]);
    assert.deepEqual(ids(phase, 0), []);
  });

  test("the both-jokers exception shows both Jokers in the loser's hand to everyone else", () => {
    const phase: ExchangePhase = { kind: "twoJokers", winnerIdx: 0, loserIdx: 1 };
    assert.deepEqual(ids(phase, 0), ["joker_bw", "joker_colored"]);
    assert.deepEqual(ids(phase, 2), ["joker_bw", "joker_colored"]);
    assert.deepEqual(ids(phase, 1), []);
  });

  test("a partner's known card is no threat, so it is left out", () => {
    assert.deepEqual(ids(exchange(0, 1, c("6", "clubs")), 2, 0), ["5_spades"]);
    assert.deepEqual(ids(exchange(0, 1, c("6", "clubs")), 2, 1), ["6_clubs"]);
  });

  test("no exchange this round means no known cards", () => {
    assert.deepEqual(ids(undefined, 1), []);
  });
});

describe("losesLeadToExchangeCard", () => {
  test("a single lower than the known card loses to it, an equal one does not", () => {
    assert.equal(losesLeadToExchangeCard(buildCombination([c("5", "clubs")])!, c("K", "hearts")), true);
    assert.equal(losesLeadToExchangeCard(buildCombination([c("K", "clubs")])!, c("K", "hearts")), false);
  });

  test("a pair cannot lose to one card", () => {
    const pair = buildCombination([c("5", "clubs"), c("5", "hearts")])!;
    assert.equal(losesLeadToExchangeCard(pair, c("K", "hearts")), false);
  });
});

describe("every tier: never lead the exact card known to lose", () => {
  for (const personality of ["luan", "besnik", "gent"] as const) {
    test(`${personality} leads the safe alternative instead of the known-beaten card`, () => {
      const hand = [c("4", "hearts"), c("9", "clubs")];
      const me = makePlayer(0, hand, { type: "bot", personality });
      const knownOpponentCards = [c("6", "spades")];

      const choice = botChoosePlay(viewOf(me, { opponentHandCounts: [8], knownOpponentCards }), () => 0.5);

      assert.ok(choice, "a bot on lead must always play something");
      assert.equal(choice!.cards[0].rank, "9", "led the 4 straight into the known 6");
    });

    test(`${personality} leads low rather than spend its 2 to stay clear of a known 2`, () => {
      const hand = [c("3", "hearts"), c("5", "clubs"), c("2", "diamonds")];
      const me = makePlayer(0, hand, { type: "bot", personality });
      const knownOpponentCards = [c("2", "spades")];

      const choice = botChoosePlay(viewOf(me, { opponentHandCounts: [8], knownOpponentCards }), () => 0.5);

      assert.equal(choice?.cards[0].rank, "3", "spent the 2 on a lead");
    });

    test(`${personality} leads a straight through its 2 when one more play empties the hand`, () => {
      const hand = [c("3", "hearts"), c("4", "clubs"), c("5", "clubs"), c("9", "spades"), c("A", "hearts"), c("2", "diamonds")];
      const me = makePlayer(0, hand, { type: "bot", personality });
      const knownOpponentCards = [c("2", "spades")];

      const choice = botChoosePlay(viewOf(me, { opponentHandCounts: [8], knownOpponentCards }), () => 0.5);

      assert.equal(choice?.cards.length, 5, "led a single under the known 2");
    });

    test(`${personality} with two cards left leads the low one and keeps its 2 to go out on`, () => {
      const me = makePlayer(0, [c("3", "hearts"), c("2", "diamonds")], { type: "bot", personality });
      const knownOpponentCards = [c("K", "spades")];

      const choice = botChoosePlay(viewOf(me, { opponentHandCounts: [8], knownOpponentCards }), () => 0.5);

      assert.equal(choice?.cards[0].rank, "3");
    });

    test(`${personality} still leads something when every play loses to the known card`, () => {
      const hand = [c("4", "hearts"), c("5", "clubs")];
      const me = makePlayer(0, hand, { type: "bot", personality });
      const knownOpponentCards = [c("9", "spades")];

      const choice = botChoosePlay(viewOf(me, { opponentHandCounts: [8], knownOpponentCards }), () => 0.5);

      assert.ok(choice, "no safe lead exists, but a new round cannot be passed");
    });
  }

  test("responding is not leading — the filter does not touch an answer to a play", () => {
    const hand = [c("4", "hearts"), c("9", "clubs")];
    const me = makePlayer(0, hand, { type: "bot", personality: "besnik" });
    const lastPlayed = buildCombination([c("3", "diamonds")])!;
    const knownOpponentCards = [c("6", "spades")];

    const withKnown = botChoosePlay(viewOf(me, { toBeat: lastPlayed, opponentHandCounts: [8], knownOpponentCards }), () => 0.5);
    const without = botChoosePlay(viewOf(me, { toBeat: lastPlayed, opponentHandCounts: [8] }), () => 0.5);

    assert.equal(withKnown?.cards[0].id, without?.cards[0].id);
  });

  test("a known card already spent no longer bends the lead — it is stale", () => {
    const hand = [c("4", "hearts"), c("9", "clubs")];
    const me = makePlayer(0, hand, { type: "bot", personality: "luan" });
    const knownOpponentCards = [c("6", "spades")];
    // All four 6s accounted for by the public tally: the opponent cannot
    // still be holding the one the exchange gave it.
    const playedRanks = new Array<number>(RANK_SLOTS).fill(0);
    playedRanks[getRankStrength("6")] = 4;

    const choice = botChoosePlay(viewOf(me, { opponentHandCounts: [8], playedRanks, knownOpponentCards }), () => 0.5);

    assert.equal(choice?.cards[0].rank, "4", "avoided a card that was already gone");
  });
});

describe("autoMoveForSeat wires the public exchange into every seat that leads", () => {
  const leadOf = (state: ReturnType<typeof makeState>, seat: number) => {
    const next = autoMoveForSeat(state, seat, "bot", () => 0.5)?.state;
    assert.ok(next, "the seat on lead must play something");
    return state.players[seat].hand.filter(
      (card) => !next!.players[seat].hand.some((left) => left.id === card.id)
    );
  };

  test("the loser does not lead under its own former card now in the winner's hand", () => {
    const state = makeState(
      { players: [
        makePlayer(0, [c("9", "clubs"), c("K", "hearts")], { type: "bot", personality: "luan" }),
        makePlayer(1, [c("4", "hearts"), c("Q", "spades")], { type: "bot", personality: "luan" }),
      ],
        currentTurnIndex: 1,
        lastPlayedBy: 1,
        openingCard: null,
        exchangePhase: exchange(0, 1, c("6", "diamonds")),
      }
    );

    const next = autoMoveForSeat(state, 1, "bot", () => 0.5)?.state;

    assert.ok(next, "the loser must lead something");
    const played = state.players[1].hand.filter(
      (card) => !next!.players[1].hand.some((left) => left.id === card.id)
    );
    assert.equal(played.length, 1);
    assert.equal(played[0].rank, "Q", "led the 4 into the winner's known 6");
  });

  test("a bystander does not lead under either card the ceremony showed it", () => {
    const state = makeState({
      players: [
        makePlayer(0, [c("6", "diamonds"), c("K", "hearts")], { type: "bot", personality: "luan" }),
        makePlayer(1, [c("5", "spades"), c("Q", "spades")], { type: "bot", personality: "luan" }),
        makePlayer(2, [c("4", "hearts"), c("9", "clubs")], { type: "bot", personality: "luan" }),
      ],
      currentTurnIndex: 2,
      lastPlayedBy: 2,
      exchangePhase: exchange(0, 1, c("6", "diamonds")),
    });

    assert.deepEqual(leadOf(state, 2).map((card) => card.rank), ["9"], "led the 4 under the known 5 and 6");
  });

  test("a bystander shown both Jokers leads a pair rather than a single either Joker beats", () => {
    const state = makeState({
      players: [
        makePlayer(0, [c("9", "clubs"), c("K", "hearts")], { type: "bot", personality: "luan" }),
        makePlayer(1, [c("Q", "spades"), c("K", "clubs")], { type: "bot", personality: "luan" }),
        makePlayer(2, [c("4", "hearts"), c("4", "clubs"), c("9", "diamonds")], { type: "bot", personality: "luan" }),
      ],
      currentTurnIndex: 2,
      lastPlayedBy: 2,
      exchangePhase: { kind: "twoJokers", winnerIdx: 0, loserIdx: 1 },
    });

    assert.deepEqual(leadOf(state, 2).map((card) => card.rank), ["4", "4"], "led a single into the shown Jokers");
  });
});
