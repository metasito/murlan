import { test } from "node:test";
import assert from "node:assert/strict";
import { activeGames } from "../../server/game/gameRoom.ts";
import { arm, pending } from "../../server/game/gameTimers.ts";
import { claimRoom, ownsRoom } from "../../server/game/gameOwnership.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { scriptLock } from "../helpers/scriptedLock.ts";
import { shutDown } from "../helpers/shutDown.ts";

const ROOM = "shutdown-stops-tables-room";

test("a shutdown stops every table before the drain, and drops the locks only after it", async (t) => {
  scriptLock(t);
  assert.equal(await claimRoom(ROOM), true);

  activeGames.set(ROOM, onlineTable({ roomId: ROOM }));
  let botMoved = false;
  arm("bot", ROOM, 60_000, () => {
    botMoved = true;
  });

  const atPoolEnd: { botArmed?: boolean; locked?: boolean } = {};
  const exits = await shutDown(t, async () => {
    atPoolEnd.botArmed = pending("bot", ROOM);
    atPoolEnd.locked = ownsRoom(ROOM);
  });

  assert.deepEqual(exits, [0]);
  assert.equal(atPoolEnd.botArmed, false, "a table was still playing while the pool drained");
  assert.equal(atPoolEnd.locked, true, "the room's lock was gone before the pool had drained");
  assert.equal(ownsRoom(ROOM), false, "the shutdown never handed the room back");
  assert.equal(botMoved, false);
});
