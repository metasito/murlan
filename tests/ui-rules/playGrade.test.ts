// tests/ui-rules/playGrade.test.ts — how grand a run is, as the table and its sound both read it.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Card } from "../../lib/game/gameEngine.ts";
import { playGrade } from "../../lib/playGrade.ts";

const cards = (n: number, suit: Card["suit"] = "hearts"): Card[] => Array.from({ length: n }, (_, i) => ({ id: `${i}`, rank: "3", suit, isJoker: false }));

test("a run is graded by its length", () => {
  const runs = [5, 6, 7, 9, 10, 13].map((n) => playGrade({ type: "straight", cards: cards(n) }));
  assert.deepEqual(runs.map((g) => g.run), [1, 1, 2, 2, 3, 3]);
  assert.deepEqual(runs.map((g) => g.cards), [5, 6, 7, 9, 10, 13]);
  assert.ok(runs.every((g) => g.suit === null));
});

test("a royal straight has its suit besides, and no other play is a run", () => {
  assert.deepEqual(playGrade({ type: "royal_straight", cards: cards(7, "clubs") }), { run: 2, cards: 7, suit: "clubs" });
  for (const type of ["single", "pair", "triple", "bomb"] as const) assert.deepEqual(playGrade({ type, cards: cards(2) }), { run: 0, cards: 2, suit: null });
});
