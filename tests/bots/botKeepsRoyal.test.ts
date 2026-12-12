import { test } from "node:test";
import assert from "node:assert/strict";
import { botChoosePlay } from "../../lib/game/bot.ts";
import { BOT_PERSONALITIES } from "../../lib/game/botPersonalities.ts";
import { buildCombination } from "../../lib/game/gameEngine.ts";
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

test("with every opponent holding 14+ cards a royal that is the only answer is kept", () => {
  const { top, hand } = onlyAnswerIsRoyal();
  for (const personality of BOT_PERSONALITIES) {
    for (const rngValue of [0, 0.5, 0.99]) {
      const choice = choose(hand, personality.id, rngValue, { toBeat: top, opponentHandCounts: [14, 15, 16] });
      assert.equal(choice, null, `${personality.id} at ${rngValue}`);
    }
  }
});

test("a royal that is the only answer is played once an opponent is under 14 cards", () => {
  const { top, hand } = onlyAnswerIsRoyal();
  const choice = choose(hand, "besnik", 0.5, { toBeat: top, opponentHandCounts: [13, 15, 16] });
  assert.equal(choice?.type, "royal_straight");
});

test("a royal that empties the hand is played however many cards the opponents hold", () => {
  const { top } = onlyAnswerIsRoyal();
  const choice = choose(royalSpades, "besnik", 0.5, { toBeat: top, opponentHandCounts: [14, 15, 16] });
  assert.equal(choice?.type, "royal_straight");
});

test("a forced split spends a card of the royal, not the whole royal", () => {
  const hand = [...royalSpades, c("4", "diamonds")];
  const top = buildCombination([c("4", "hearts")])!;
  for (const personality of BOT_PERSONALITIES) {
    for (const rngValue of [0, 0.5, 0.99]) {
      const choice = choose(hand, personality.id, rngValue, { toBeat: top });
      assert.ok(choice, `${personality.id} at ${rngValue} passed`);
      assert.equal(choice.cards.length, 1);
      assert.ok(royalIds.has(choice.cards[0].id));
    }
  }
});
