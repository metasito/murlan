// tests/ui-rules/playGrade.test.ts — how grand a run is, as the table and its sound both read it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDeck, type Card } from "../../lib/game/gameEngine.ts";
import { playGrade } from "../../lib/playGrade.ts";

const cards = (n: number, suit: Card["suit"] = "hearts"): Card[] => Array.from({ length: n }, (_, i) => ({ id: `${i}`, rank: "3", suit, isJoker: false }));

test("a run is graded by its length", () => {
  const runs = [5, 6, 7, 9, 10, 13].map((n) => playGrade({ type: "straight", cards: cards(n) }));
  assert.deepEqual(runs.map((g) => g.run), [1, 1, 2, 2, 3, 3]);
  assert.deepEqual(runs.map((g) => g.cards), [5, 6, 7, 9, 10, 13]);
  assert.ok(runs.every((g) => g.suit === null));
});

test("a royal straight has its suit besides, and no other play is a run", () => {
  assert.deepEqual(playGrade({ type: "royal_straight", cards: cards(7, "clubs") }), { height: 2, run: 2, cards: 7, suit: "clubs" });
  for (const type of ["single", "pair", "triple", "bomb"] as const) assert.deepEqual(playGrade({ type, cards: cards(2) }), { height: 0, run: 0, cards: 2, suit: null });
});

test("a card, a pair and three stand as high as their rank, a run as it is long, and a bomb needs no more", () => {
  const of = (rank: Card["rank"], isJoker = false): Card => ({ id: rank, rank, suit: "hearts", isJoker });
  const joker = createDeck().find((c) => c.isJoker)!;
  for (const type of ["single", "pair", "triple"] as const) {
    assert.deepEqual((["3", "10", "J", "Q", "K", "A", "2"] as const).map((rank) => playGrade({ type, cards: [of(rank)] }).height), [0, 0, 1, 1, 1, 2, 2]);
  }
  assert.equal(playGrade({ type: "single", cards: [joker] }).height, 3);
  assert.deepEqual([5, 7, 10].map((n) => playGrade({ type: "straight", cards: cards(n) }).height), [1, 2, 3]);
  assert.equal(playGrade({ type: "bomb", cards: [of("A"), of("A"), of("A"), of("A")] }).height, 0);
});
