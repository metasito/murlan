import { test } from "node:test";
import assert from "node:assert/strict";
import { card as c, joker } from "../support/game.ts";
import {
  buildCombination,
  cardIdsInLegalPlays,
  completionsAround,
  type Card,
  type Combination,
  type TableDemand,
} from "../../lib/game/gameEngine.ts";

const demand = (toBeat: Card[] | null, mustInclude: Card | null = null): TableDemand => ({
  toBeat: toBeat && buildCombination(toBeat),
  mustInclude,
});
const shape = (plays: Combination[]) => plays.map((play) => `${play.type}:${play.cards.length}`);
const run = (ranks: readonly Parameters<typeof c>[0][], suits = ["hearts", "clubs", "diamonds", "spades", "hearts"] as const) =>
  ranks.map((rank, i) => c(rank, suits[i % suits.length]));

test("over a single, a touched card completes only the single, never a pair", () => {
  const hand = [c("J", "diamonds"), c("J", "spades"), c("4", "clubs")];
  assert.deepEqual(shape(completionsAround(hand, demand([c("10", "hearts")]), "J_spades")), ["single:1"]);
});

test("over a pair, the touched card completes only pairs holding it", () => {
  const hand = [c("J", "diamonds"), c("J", "spades"), c("J", "hearts"), c("4", "clubs")];
  const options = completionsAround(hand, demand([c("10", "clubs"), c("10", "hearts")]), "J_spades");
  assert.deepEqual(shape(options), ["pair:2"]);
  assert.ok(options[0].cards.some((card) => card.id === "J_spades"));
});

test("a straight is offered before a pair on a lead, and the touched card is in every option", () => {
  const hand = [...run(["4", "5", "6", "7", "8"]), c("6", "spades")];
  const options = completionsAround(hand, demand(null), hand[2].id);
  assert.deepEqual(shape(options), ["single:1", "pair:2", "straight:5"]);
  for (const play of options) assert.ok(play.cards.some((card) => card.id === hand[2].id));
});

test("straights are listed from the lowest, each holding the touched card", () => {
  const hand = run(["4", "5", "6", "7", "8", "9"]);
  const toBeat = run(["3", "4", "5", "6", "7"]);
  const options = completionsAround(hand, demand(toBeat), hand[2].id);
  assert.deepEqual(shape(options), ["straight:5", "straight:5"]);
  assert.ok(options[0].strength < options[1].strength);
  for (const play of options) assert.ok(play.cards.some((card) => card.id === hand[2].id));
});

test("a royal straight over a lower royal lists the royal and nothing weaker", () => {
  const hearts = (["4", "5", "6", "7", "8"] as const).map((rank) => c(rank, "hearts"));
  const toBeat = (["3", "4", "5", "6", "7"] as const).map((rank) => c(rank, "clubs"));
  assert.deepEqual(shape(completionsAround(hearts, demand(toBeat), hearts[1].id)), ["royal_straight:5"]);
});

test("a card that cannot join a straight over a straight yields no option", () => {
  const hand = [...run(["4", "5", "6", "7", "8"]), c("K", "spades")];
  const toBeat = (["3", "4", "5", "6", "7"] as const).map((rank, i) => c(rank, i % 2 ? "clubs" : "hearts"));
  assert.deepEqual(completionsAround(hand, demand(toBeat), "K_spades"), []);
});

test("the opening lead admits only plays holding the 3 of spades, whichever card is touched", () => {
  const spade3 = c("3", "spades");
  const hand = [spade3, c("3", "hearts"), c("9", "clubs")];
  const opening = demand(null, spade3);
  assert.deepEqual(shape(completionsAround(hand, opening, "3_hearts")), ["pair:2"]);
  assert.deepEqual(shape(completionsAround(hand, opening, spade3.id)), ["single:1", "pair:2"]);
  assert.deepEqual(completionsAround(hand, opening, "9_clubs"), []);
});

test("a straight through the opening card is offered from any of its cards", () => {
  const spade3 = c("3", "spades");
  const hand = [spade3, c("4", "hearts"), c("5", "clubs"), c("6", "diamonds"), c("7", "hearts"), c("Q", "clubs")];
  assert.deepEqual(shape(completionsAround(hand, demand(null, spade3), "6_diamonds")), ["straight:5"]);
});

test("nothing beats the pile: every card yields no option, so there is only a pass", () => {
  const hand = [c("4", "clubs"), c("5", "hearts"), c("9", "spades")];
  const pile = demand([c("A", "clubs"), c("A", "hearts")]);
  for (const card of hand) assert.deepEqual(completionsAround(hand, pile, card.id), []);
  assert.equal(cardIdsInLegalPlays(hand, pile).size, 0);
});

test("a card not in the hand yields no option", () => {
  assert.deepEqual(completionsAround([c("9", "clubs")], demand(null), "9_hearts"), []);
});

test("a bomb answers a pile of any size and is the touched card's last option", () => {
  const sevens = (["clubs", "hearts", "diamonds", "spades"] as const).map((suit) => c("7", suit));
  const pile = demand([c("A", "clubs"), c("A", "hearts")]);
  const options = completionsAround(sevens, pile, "7_clubs");
  assert.deepEqual(shape(options), ["bomb:4"]);
  assert.deepEqual(shape(completionsAround(sevens, demand(null), "7_clubs")), ["single:1", "pair:2", "triple:3", "bomb:4"]);
});

test("a bomb is beaten only by a higher bomb", () => {
  const sevens = (["clubs", "hearts", "diamonds", "spades"] as const).map((suit) => c("7", suit));
  const eights = (["clubs", "hearts", "diamonds", "spades"] as const).map((suit) => c("8", suit));
  assert.deepEqual(completionsAround(sevens, demand(eights), "7_clubs"), []);
  assert.deepEqual(shape(completionsAround(eights, demand(sevens), "8_clubs")), ["bomb:4"]);
});

test("a card has an option exactly when cardIdsInLegalPlays names it", () => {
  const hands: [Card[], TableDemand][] = [
    [[c("J", "diamonds"), c("J", "spades"), c("3", "clubs"), c("Q", "hearts")], demand([c("10", "diamonds")])],
    [[...run(["4", "5", "6", "7", "8", "9"]), c("2", "spades")], demand(run(["3", "4", "5", "6", "7"]))],
    [[c("3", "spades"), c("3", "hearts"), c("9", "clubs")], demand(null, c("3", "spades"))],
  ];
  for (const [hand, table] of hands) {
    const named = cardIdsInLegalPlays(hand, table);
    for (const card of hand) assert.equal(completionsAround(hand, table, card.id).length > 0, named.has(card.id), card.id);
  }
});

test("the cycle runs by card count, then strength, with a bomb last and the touched single first", () => {
  const hearts = (["4", "5", "6", "7", "8"] as const).map((rank) => c(rank, "hearts"));
  const hand = [...hearts, c("9", "clubs"), c("6", "spades"), c("6", "clubs"), c("6", "diamonds")];
  const options = completionsAround(hand, demand(null), "6_hearts");
  assert.deepEqual(shape(options), [
    "single:1", "pair:2", "triple:3", "royal_straight:5", "straight:5", "straight:6", "bomb:4",
  ]);
  assert.ok(options[3].strength < options[4].strength);
  assert.ok(options.every((play) => play.cards.some((card) => card.id === "6_hearts")));
});

test("a joker's only option is its single", () => {
  const hand = [joker("bw"), c("3", "clubs"), c("3", "hearts")];
  assert.deepEqual(shape(completionsAround(hand, demand(null), "joker_bw")), ["single:1"]);
});
