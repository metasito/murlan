import { test } from "node:test";
import assert from "node:assert/strict";
import { botChoosePlay, EARLY_ROUND_HAND_SHARE } from "../../lib/game/bot.ts";
import { BOT_PERSONALITIES } from "../../lib/game/botPersonalities.ts";
import { buildCombination, dealtHandSize } from "../../lib/game/gameEngine.ts";
import type { Card, Combination } from "../../lib/game/gameEngine.ts";
import { card as c, seat, viewOf } from "../support/game.ts";

const royalSpades = [c("3", "spades"), c("4", "spades"), c("5", "spades"), c("6", "spades"), c("7", "spades")];

const handA = [...royalSpades, c("9", "hearts"), c("9", "clubs"), c("J", "diamonds"), c("K", "hearts"), c("A", "clubs")];
const handB = [
  ...royalSpades,
  c("3", "hearts"), c("3", "clubs"), c("J", "diamonds"), c("K", "hearts"), c("A", "clubs"),
  c("Q", "hearts"), c("8", "clubs"), c("10", "clubs"), c("2", "hearts"),
];

const royalIds = new Set(royalSpades.map((x) => x.id));
const splitsRoyal = (play: Combination | null) =>
  play !== null && play.type !== "royal_straight" && play.cards.some((x) => royalIds.has(x.id));

const choose = (hand: Card[], personality: string, rngValue: number, over = {}) =>
  botChoosePlay(
    viewOf(seat(0, hand, { type: "bot", personality: personality as never }), {
      opponentHandCounts: [6, 6, 6],
      ...over,
    }),
    () => rngValue
  );

for (const [name, hand] of [["A", handA], ["B", handB]] as const) {
  for (const personality of BOT_PERSONALITIES) {
    for (const rngValue of [0, 0.5, 0.99]) {
      test(`hand ${name}: ${personality.id} leads without splitting the royal (rng ${rngValue})`, () => {
        assert.equal(splitsRoyal(choose(hand, personality.id, rngValue)), false);
      });
    }
  }
}

test("a response never splits a held royal either", () => {
  const top = buildCombination([c("4", "hearts")])!;
  for (const personality of BOT_PERSONALITIES) {
    for (const rngValue of [0, 0.5, 0.99]) {
      assert.equal(splitsRoyal(choose(handA, personality.id, rngValue, { toBeat: top })), false);
    }
  }
});

for (const [rest, answer] of [
  [[c("7", "hearts"), c("K", "spades")], "7_hearts"],
  [[c("7", "hearts"), c("3", "spades"), c("4", "diamonds")], "7_hearts"],
] as const) {
  const hand = [...(["5", "6", "7", "8", "9"] as const).map((rank) => c(rank, "clubs")), ...rest];
  for (const personality of BOT_PERSONALITIES) {
    test(`${personality.id} answers with the card outside the royal when the royal holds its equal, ${hand.length} cards`, () => {
      const choice = choose(hand, personality.id, 0.5, { toBeat: buildCombination([c("6", "hearts")])! });
      assert.deepEqual(choice?.cards.map((x) => x.id), [answer]);
    });
  }
}

test("a hand-emptying play that uses royal cards is still chosen", () => {
  const hand = [...royalSpades, c("8", "hearts")];
  for (const personality of BOT_PERSONALITIES) {
    const choice = choose(hand, personality.id, 0.5);
    assert.equal(choice?.type, "straight");
    assert.equal(choice?.cards.length, hand.length);
  }
});

test("an opening 3 of spades inside the royal leads without spending the royal", () => {
  const start = royalSpades[0];
  for (const personality of BOT_PERSONALITIES) {
    const choice = choose(handA, personality.id, 0, { mustInclude: start });
    assert.ok(choice?.cards.some((x) => x.id === start.id));
    assert.notEqual(choice?.type, "royal_straight");
  }
});

const onlyAnswerIsRoyal = () => {
  const top = buildCombination([c("4", "hearts"), c("5", "hearts"), c("6", "hearts"), c("7", "hearts"), c("8", "clubs")])!;
  const hand = [...royalSpades, c("9", "hearts"), c("J", "diamonds")];
  return { top, hand };
};

for (const seats of [2, 3, 4]) {
  const dealt = dealtHandSize(seats);
  const early = Math.ceil(EARLY_ROUND_HAND_SHARE * dealt);
  const over = (opponentHandCounts: number[]) => ({ dealtHandSize: dealt, opponentHandCounts });

  test(`${seats} seats: a royal that is the only answer is kept while every opponent holds ${early}+ cards`, () => {
    const { top, hand } = onlyAnswerIsRoyal();
    for (const personality of BOT_PERSONALITIES) {
      for (const rngValue of [0, 0.5, 0.99]) {
        const choice = choose(hand, personality.id, rngValue, { toBeat: top, ...over([early, dealt, dealt]) });
        assert.equal(choice, null, `${personality.id} at ${rngValue}`);
      }
    }
  });

  test(`${seats} seats: a plain straight that answers too is played, the royal kept`, () => {
    const { top, hand } = onlyAnswerIsRoyal();
    const plain = [c("5", "clubs"), c("6", "diamonds"), c("7", "clubs"), c("8", "diamonds"), c("9", "clubs")];
    const choice = choose([...hand, ...plain], "besnik", 0.5, { toBeat: top, ...over([early, dealt, dealt]) });
    assert.equal(choice?.type, "straight");
  });

  test(`${seats} seats: that royal is played once an opponent is under ${early} cards`, () => {
    const { top, hand } = onlyAnswerIsRoyal();
    const choice = choose(hand, "besnik", 0.5, { toBeat: top, ...over([early - 1, dealt, dealt]) });
    assert.equal(choice?.type, "royal_straight");
  });

  test(`${seats} seats: a royal that empties the hand is played whatever the opponents hold`, () => {
    const { top } = onlyAnswerIsRoyal();
    const choice = choose(royalSpades, "besnik", 0.5, { toBeat: top, ...over([dealt, dealt, dealt]) });
    assert.equal(choice?.type, "royal_straight");
  });
}

test("a forced split spends a card of the royal, not the whole royal, and the hard tier passes instead", () => {
  const hand = [...royalSpades, c("4", "diamonds")];
  const top = buildCombination([c("4", "hearts")])!;
  for (const personality of BOT_PERSONALITIES) {
    for (const rngValue of [0, 0.5, 0.99]) {
      const choice = choose(hand, personality.id, rngValue, { toBeat: top });
      if (personality.difficulty === "hard") {
        assert.equal(choice, null);
        continue;
      }
      assert.ok(choice, `${personality.id} at ${rngValue} passed`);
      assert.equal(choice.cards.length, 1);
      assert.ok(royalIds.has(choice.cards[0].id));
    }
  }
});
