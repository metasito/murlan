import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateAchievements, ACHIEVEMENTS } from "../../lib/achievements.ts";
import { drawnTeamsMatch } from "../helpers/drawnTeamsMatch.ts";

const base = { userId: "u1", placement: 1, playerCount: 4, playedBomb: false, playedJoker: false, matchWon: false, opponentsFinished: 3 };

test("winning a round unlocks first_win", () => {
  assert.ok(evaluateAchievements(base).includes("first_win"));
});

test("winning without a joker unlocks purist", () => {
  assert.ok(evaluateAchievements({ ...base, playedJoker: false }).includes("purist"));
  assert.ok(!evaluateAchievements({ ...base, playedJoker: true }).includes("purist"));
});

test("losing unlocks nothing", () => {
  assert.deepEqual(evaluateAchievements({ ...base, placement: 4 }), []);
});

test("an abandoned round unlocks nothing, whatever it would otherwise have earned", () => {
  // The placement on an abandoned seat is assigned when the player walks out,
  // so nothing about it was played for. Built from a result that earns half
  // the catalogue, so this cannot pass by accident.
  const winning = { ...base, matchWon: true, playedBomb: true, playedJoker: true };
  assert.ok(evaluateAchievements(winning).length > 0);
  assert.deepEqual(evaluateAchievements({ ...winning, abandoned: true }), []);
  assert.deepEqual(evaluateAchievements({ ...winning, cutShort: true }), [], "nor does a round somebody else's leaving ended");
});

test("a drawn teams match earns no match-win achievement for either pair", () => {
  const { gameResults } = drawnTeamsMatch();
  const earned = gameResults.flatMap((r) => evaluateAchievements(r));
  assert.ok(earned.includes("first_win"), "the round winner still earns the round's own achievements");
  assert.ok(!earned.includes("match_champion"));
  assert.ok(!earned.includes("iron_will"));
});

test("every achievement has translation keys present in the catalogue", async () => {
  // locales/it.ts has a named export `it`, not a default export (see
  // tests/ui-rules/i18n.test.ts for the same import shape) — the brief's literal
  // `{ default: it }` destructure would resolve to undefined here.
  const { it } = await import("../../locales/it.ts");
  for (const a of ACHIEVEMENTS) {
    assert.ok(a.nameKey in it, `missing ${a.nameKey}`);
    assert.ok(a.descKey in it, `missing ${a.descKey}`);
  }
});

test("every achievement is reachable by at least one constructible GameResult", () => {
  // Guards against dead-code predicates like the original `full_table`,
  // which required `opponentsFinished === 3` in a 4-player game even though
  // lib/game/gameEngine.ts:687-690 (the last-place player is auto-assigned their
  // finish position without ever emptying their hand — see docs/product/GAME-RULES.md
  // §9) caps `opponentsFinished` at `playerCount - 2` for the winner. That
  // predicate could never fire for any real game. This test brute-forces
  // every combination of field values that the real engine can actually
  // produce and asserts every achievement id shows up at least once.
  const earned = new Set<string>();
  for (const playerCount of [2, 3, 4]) {
    // opponentsFinished never includes the last-place player, who is
    // auto-assigned without going out — so it tops out at playerCount - 2.
    const maxOpponentsFinished = Math.max(0, playerCount - 2);
    for (let placement = 1; placement <= playerCount; placement++) {
      for (const playedBomb of [false, true]) {
        for (const playedJoker of [false, true]) {
          for (const matchWon of [false, true]) {
            for (let opponentsFinished = 0; opponentsFinished <= maxOpponentsFinished; opponentsFinished++) {
              const result = {
                userId: "u1",
                placement,
                playerCount,
                playedBomb,
                playedJoker,
                matchWon,
                opponentsFinished,
              };
              for (const id of evaluateAchievements(result)) earned.add(id);
            }
          }
        }
      }
    }
  }

  for (const a of ACHIEVEMENTS) {
    assert.ok(earned.has(a.id), `${a.id} is unreachable by any constructible GameResult`);
  }
});
