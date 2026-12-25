// tests/engine/profileStats.test.ts — the trends the profile draws from a player's
// finished matches.
//
// The case that ships broken is the small one: a player with three matches, or
// none. Every shape here has to say something honest at that size rather than
// produce an empty chart with axes.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  recentForm,
  placementDistribution,
  byTable,
  RECENT_FORM_LIMIT,
  type MatchRecord,
} from "../../lib/profileStats.ts";

/** `n` days ago, so ordering is explicit rather than incidental. */
const match = (daysAgo: number, placement: number, playerCount = 4, gameMode: MatchRecord["gameMode"] = "free_for_all"): MatchRecord => ({
  finishedAt: new Date(Date.UTC(2026, 7, 20 - daysAgo)).toISOString(),
  placement,
  playerCount,
  gameMode,
});

describe("recent form", () => {
  test("reads newest first, whatever order the rows arrived in", () => {
    const history = [match(3, 4), match(1, 1), match(2, 2)];

    assert.deepEqual(recentForm(history), [1, 2, 4]);
  });

  test("is bounded, so a long history cannot grow the strip", () => {
    const history = Array.from({ length: 40 }, (_, i) => match(i, (i % 4) + 1));

    assert.equal(recentForm(history).length, RECENT_FORM_LIMIT);
    assert.equal(recentForm(history, 3).length, 3);
  });

  test("three matches produce three results, not a padded row", () => {
    assert.deepEqual(recentForm([match(1, 1), match(2, 3), match(3, 2)]), [1, 3, 2]);
  });

  test("no matches produce nothing to draw", () => {
    assert.deepEqual(recentForm([]), []);
  });
});

describe("placement distribution", () => {
  test("counts every place there is, each against the one reached most", () => {
    const history = [match(1, 1), match(2, 1), match(3, 2), match(4, 4)];

    assert.deepEqual(placementDistribution(history), [
      { placement: 1, played: 2, share: 1 },
      { placement: 2, played: 1, share: 0.5 },
      { placement: 3, played: 0, share: 0 },
      { placement: 4, played: 1, share: 0.5 },
    ]);
  });

  test("no matches distribute nothing, and divide by nothing", () => {
    assert.deepEqual(placementDistribution([]), []);
  });
});

describe("by table", () => {
  const never = { played: 0, won: 0, averagePlacement: null, share: 0 };

  test("splits results by table, because a player can be strong at one, and names the ones never played", () => {
    const history = [match(1, 1, 3), match(2, 2, 3), match(3, 4, 4), match(4, 1, 4), match(5, 1, 4)];

    assert.deepEqual(byTable(history), [
      { table: 2, ...never },
      { table: 3, played: 2, won: 1, averagePlacement: 1.5, share: 0.75 },
      { table: 4, played: 3, won: 2, averagePlacement: 2, share: 2 / 3 },
      { table: "teams", ...never },
    ]);
  });

  test("two against two is a table of its own, not one of four", () => {
    const [, , four, teams] = byTable([match(1, 2, 4, "teams"), match(2, 3, 4, "teams")]);

    assert.equal(four?.played, 0);
    assert.deepEqual(teams, { table: "teams", played: 2, won: 0, averagePlacement: 2.5, share: 0.5 });
  });

  test("no matches leave every table unplayed", () => {
    assert.deepEqual(byTable([]).map(({ averagePlacement }) => averagePlacement), [null, null, null, null]);
  });
});
