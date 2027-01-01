import { test } from "node:test";
import assert from "node:assert/strict";
import { turnsLeft } from "../../lib/game/turnsLeft.ts";
import type { Card } from "../../lib/game/gameEngine.ts";
import { card as c, joker as j } from "../support/game.ts";

const run = (...ranks: Card["rank"][]) => ranks.map((rank, i) => c(rank, i % 2 ? "hearts" : "clubs"));

const CASES: [string, Card[], number][] = [
  ["an empty hand", [], 0],
  ["a pair, a triple and a bomb are a play each", [
    c("4", "clubs"), c("4", "hearts"),
    c("9", "clubs"), c("9", "hearts"), c("9", "spades"),
    c("K", "clubs"), c("K", "hearts"), c("K", "spades"), c("K", "diamonds"),
  ], 3],
  ["each joker is a play of its own, in no straight", [j("bw"), j("colored"), ...run("3", "4", "5", "6")], 6],
  ["four in a row save nothing", run("3", "4", "5", "6"), 4],
  ["five in a row are one play", run("3", "4", "5", "6", "7"), 1],
  ["the Ace ends a straight high", run("10", "J", "Q", "K", "A"), 1],
  ["the Ace starts a straight low, the 2 above it", run("A", "2", "3", "4", "5"), 1],
  ["the Ace never joins both ends", run("Q", "K", "A", "2", "3"), 5],
  ["all thirteen ranks are one play", run("A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"), 1],
  ["a second Ace outlives the thirteen, which use one", [...run("A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"), c("A", "spades")], 2],
  ["a straight through pairs leaves the pairs' other cards behind", [...run("3", "4", "5", "6", "7"), c("4", "spades"), c("5", "spades")], 3],
  ["a straight that clears a single rank saves nothing", [
    ...run("3", "4", "5", "6", "7"), c("3", "spades"), c("4", "spades"), c("5", "spades"), c("6", "spades"),
  ], 5],
  ["two straights sharing their middle", [...run("3", "4", "5", "6", "7", "8", "9"), ...[c("5", "spades"), c("6", "spades"), c("7", "spades")]], 2],
];

for (const [name, hand, plays] of CASES) test(`${name}: ${plays}`, () => assert.equal(turnsLeft(hand), plays));
