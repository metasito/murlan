// #850 clause 6, narrowed by #2459: a match everybody left before a single point is scored is voided
// for every seat — nothing earned, nothing taken, rated for nobody. With somebody still at the table
// it is a match won.
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { vacateSeat } from "../../server/game/gameTurn.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { clearRoomTimers } from "../../server/game/gameTimers.ts";
import type { OnlineGameState } from "../../server/game/gameRoom.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { roundOverSchema } from "../../shared/protocol.ts";
import { card, midRound, seat } from "../support/game.ts";

const ROOM = "void-abandoned-room";

afterEach(() => {
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
});

/** Bob walks out on Alice mid-round; answers what the table was told of the end. */
async function bobLeaves(over: Partial<OnlineGameState>) {
  const { rt, events } = recordingRuntime();
  const gameState = midRound({ players: [seat(0, [card("4", "spades")]), seat(1)] });
  activeGames.set(ROOM, onlineTable({ roomId: ROOM, gameState, playerMap: { 0: "alice", 1: "bob" }, ...over }));
  await vacateSeat(rt, ROOM, "bob");
  assert.ok(events("game:round_over")[0], "the table was not told the match is over");
  return roundOverSchema.parse(events("game:round_over")[0]);
}

describe("a match everybody left with no round yet decided is voided, not scored (#850 clause 6)", () => {
  test("the last person leaving a still-0-round match voids it: no finishingOrder, no winners", async () => {
    const over = await bobLeaves({ roundsPlayed: 0, playerMap: { 1: "bob" } });
    assert.equal(over.voided, true);
    assert.deepEqual(over.finishingOrder, []);
    assert.deepEqual(over.scores.map((line) => [line.points, line.total]), [[0, 0], [0, 0]], "a voided match scored a seat");
    assert.deepEqual(over.matchWinnerIds, []);
    assert.equal(over.recorded, false);
    // The table is gone — void is terminal, not "waiting on a rematch vote".
    assert.equal(activeGames.has(ROOM), false);
  });

  test("a walkout before anybody has a point has no winner, and is still recorded against the leaver", async () => {
    const over = await bobLeaves({ roundsPlayed: 0 });
    assert.equal(over.voided, false);
    assert.equal(over.matchOver, true);
    assert.deepEqual(over.matchWinnerIds, []);
    assert.equal(over.recorded, true);
  });

  test("once somebody has a point, whoever stays wins, even with none of their own", async () => {
    const over = await bobLeaves({ roundsPlayed: 1, cumulativeScores: { alice: 0, bob: 1 } });
    assert.deepEqual(over.matchWinnerIds, ["p0"]);
  });
});
