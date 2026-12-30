// What the Hard tier is for: beating Normal, at every table, by the margin that counting bombs
// and keeping its straights are worth: both play the same plain sense (lib/game/bot.ts). Seeded, so a change of play moves the figures and nothing else does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { simulateMatch } from "../../lib/game/simulate.ts";
import { mulberry32 } from "../support/game.ts";
import { TABLES } from "../differential/trace.ts";

const DEALS = 120;

/** Hard's share of the matches at `table` against as many Normal seats, each deal played from both sides; a draw is half. */
function hardShare(table: string): number {
  const { seats, gameMode } = TABLES[table];
  let won = 0;
  for (let seed = 1; seed <= DEALS; seed++) {
    for (const side of [0, 1]) {
      const { winners, isDraw } = simulateMatch({
        seed,
        players: Array.from({ length: seats }, (_, i) => ({
          name: `b${i}`,
          type: "bot" as const,
          personality: i % 2 === side ? ("gent" as const) : ("besnik" as const),
        })),
        gameMode,
        length: "match",
        botRng: mulberry32,
      });
      assert.ok(winners.length > 0, `seed ${seed} named no winner`);
      won += isDraw ? 0.5 : Number(winners.every((id) => Number(id.replace("player_", "")) % 2 === side));
    }
  }
  return won / (DEALS * 2);
}

const FLOORS: [string, number][] = [
  ["2", 0.54],
  ["4", 0.58],
  ["4-teams", 0.54],
];

for (const [table, floor] of FLOORS) {
  test(`Hard beats Normal in at least ${floor * 100}% of matches at table ${table}`, (t) => {
    const share = hardShare(table);
    t.diagnostic(`${(share * 100).toFixed(1)}%`);
    assert.ok(share >= floor, `Hard won ${(share * 100).toFixed(1)}%`);
  });
}
