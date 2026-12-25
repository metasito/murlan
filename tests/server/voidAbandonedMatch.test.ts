// #850 clause 6: a match abandoned before a single point is scored is voided
// for every seat — nothing earned, nothing taken, rated for nobody. This is
// gated on `game.roundsPlayed === 0`, not on the walkout alone, so a table that
// genuinely finished its first round and then loses its last human is scored
// normally rather than wiped.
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

describe("a match abandoned with no round yet decided is voided, not scored (#850 clause 6)", () => {
  test("the sole remaining seat leaving a still-0-round match voids it: no finishingOrder, no winners", async () => {
    const over = await bobLeaves({ roundsPlayed: 0 });
    assert.equal(over.voided, true);
    assert.deepEqual(over.finishingOrder, []);
    assert.deepEqual(over.scores.map((line) => [line.points, line.total]), [[0, 0], [0, 0]], "a voided match scored a seat");
    assert.deepEqual(over.matchWinnerIds, []);
    assert.equal(over.recorded, false);
    // The table is gone — void is terminal, not "waiting on a rematch vote".
    assert.equal(activeGames.has(ROOM), false);
  });

  test("the same walkout after a round has been decided is scored normally, not voided", async () => {
    const over = await bobLeaves({ roundsPlayed: 1, cumulativeScores: { alice: 3, bob: 1 } });
    assert.equal(over.voided, false, "a round was genuinely played — nothing here is voided");
  });
});
