// A file of its own: stopping the tables cannot be undone inside a process.
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { armTurn } from "../../server/game/gameTurn.ts";
import { arm, clearRoomTimers, pending, TIMER_KINDS } from "../../server/game/gameTimers.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { dealtBots, state } from "../support/game.ts";

const ROOM = "timers-after-stop-tables-room";

test("once the tables are stopped, no timer of any kind is armed", async (t) => {
  activeGames.set(ROOM, onlineTable({ roomId: ROOM, gameState: state({ players: dealtBots(2) }) }));
  t.after(() => {
    clearRoomTimers(ROOM);
    activeGames.delete(ROOM);
  });

  const { rt } = recordingRuntime();
  await rt.stopTables();

  armTurn(rt, ROOM);
  assert.equal(pending("bot", ROOM), false, "a late armTurn put a bot back on a stopped table");
  for (const kind of TIMER_KINDS) {
    arm(kind, ROOM, 60_000, () => {});
    assert.equal(pending(kind, ROOM), false, `a ${kind} timer was armed after the tables stopped`);
  }
});
