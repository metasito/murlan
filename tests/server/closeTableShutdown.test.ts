// A file of its own: stopping the tables cannot be undone inside a process.
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { heldRoom } from "../helpers/heldRoom.ts";
import { dealtTable } from "../helpers/onlineTable.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { closeTable } from "../../server/game/gamePersistence.ts";
import { activeGames } from "../../server/game/gameRoom.ts";

const ROOM = "close-table-shutdown-room";

test("a shutdown waits for a closed table's status write and row delete", async (t) => {
  const { rows } = useMemoryTableStores(t, { rows: [[ROOM, {}]] });
  let marked = false;
  const { rt } = recordingRuntime({
    persist: "real",
    writers: {
      updateRoomStatus: async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        marked = true;
      },
    },
  });
  await heldRoom(t, ROOM);
  activeGames.set(ROOM, dealtTable(ROOM));

  closeTable(rt, ROOM, null);
  await rt.stopTables();

  assert.equal(marked, true, "the shutdown went on before the room was marked finished");
  assert.equal(rows.has(ROOM), false, "the shutdown went on before the row was deleted");
});
