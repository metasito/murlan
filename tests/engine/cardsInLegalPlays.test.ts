import { test } from "node:test";
import assert from "node:assert/strict";
import { card as c } from "../support/game.ts";
import { buildCombination, cardIdsInLegalPlays, type Card } from "../../lib/game/gameEngine.ts";

const over = (toBeat: Card[] | null, hand: Card[], mustInclude: Card | null = null) =>
  [...cardIdsInLegalPlays(hand, { toBeat: toBeat && buildCombination(toBeat), mustInclude })].sort();
const ids = (cards: Card[]) => cards.map((card) => card.id).sort();

test("J♠ is as playable over 10♦ as J♦", () => {
  const legal = [c("J", "diamonds"), c("J", "spades")];
  assert.deepEqual(over([c("10", "diamonds")], [...legal, c("3", "clubs")]), ids(legal));
});

test("every jack is in some pair over a pair of 10s", () => {
  const jacks = [c("J", "diamonds"), c("J", "spades"), c("J", "hearts")];
  assert.deepEqual(over([c("10", "clubs"), c("10", "hearts")], [...jacks, c("4", "clubs")]), ids(jacks));
});

test("every jack is in some triple over three 10s", () => {
  const jacks = [c("J", "diamonds"), c("J", "spades"), c("J", "hearts")];
  const queens = [c("Q", "clubs"), c("Q", "hearts"), c("Q", "spades")];
  assert.deepEqual(
    over([c("10", "clubs"), c("10", "hearts"), c("10", "spades")], [...jacks, ...queens, c("Q", "diamonds"), c("4", "clubs")]),
    ids([...jacks, ...queens, c("Q", "diamonds")])
  );
});

test("both 10s finish a straight over 5-to-9", () => {
  const hand = [c("6", "spades"), c("7", "diamonds"), c("8", "hearts"), c("9", "clubs"), c("10", "spades"), c("10", "hearts")];
  const toBeat = [c("5", "clubs"), c("6", "diamonds"), c("7", "clubs"), c("8", "diamonds"), c("9", "hearts")];
  assert.deepEqual(over(toBeat, hand), ids(hand));
});

test("a royal straight of each suit answers a lower royal", () => {
  const hearts = (["4", "5", "6", "7", "8"] as const).map((rank) => c(rank, "hearts"));
  const spades = (["4", "5", "6", "7", "8"] as const).map((rank) => c(rank, "spades"));
  const toBeat = (["3", "4", "5", "6", "7"] as const).map((rank) => c(rank, "clubs"));
  assert.deepEqual(over(toBeat, [...hearts, ...spades]), ids([...hearts, ...spades]));
});

test("over a royal straight nothing short of a higher royal is playable", () => {
  const toBeat = (["3", "4", "5", "6", "7"] as const).map((rank) => c(rank, "clubs"));
  assert.deepEqual(over(toBeat, [c("4", "hearts"), c("5", "spades"), c("6", "hearts"), c("7", "hearts"), c("8", "hearts"), c("2", "clubs")]), []);
});

test("the opening card admits only the cards that can go with it", () => {
  const spade3 = c("3", "spades");
  assert.deepEqual(over(null, [spade3, c("3", "hearts"), c("9", "clubs")], spade3), ids([spade3, c("3", "hearts")]));
});

test("a straight beside the opening card is playable only through it", () => {
  const spade3 = c("3", "spades");
  const run = [c("4", "hearts"), c("5", "clubs"), c("6", "diamonds"), c("7", "hearts")];
  assert.deepEqual(over(null, [spade3, c("3", "hearts"), ...run, c("Q", "clubs")], spade3), ids([spade3, c("3", "hearts"), ...run]));
});

test("on a lead every card is playable", () => {
  const hand = [c("3", "hearts"), c("9", "clubs"), c("2", "spades")];
  assert.deepEqual(over(null, hand), ids(hand));
});
