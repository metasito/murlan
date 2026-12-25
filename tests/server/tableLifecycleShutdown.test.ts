import { test } from "node:test";
import assert from "node:assert/strict";
import { resumeOrphanedTables } from "../../server/game/tableLifecycle.ts";
import { __resetShutdown, beginShutdown } from "../../server/game/gameRoom.ts";
import { duelRow } from "../helpers/duelRow.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";

test("a process on its way out wakes no table, however many have a player online", async (t) => {
  useMemoryTableStores(t, { rows: [["orphan-room", duelRow()]] });
  const { rt, cluster } = recordingRuntime();
  cluster.online.add("besi");
  const routed = t.mock.method(rt, "route", async () => ({ ok: true as const }));
  t.after(__resetShutdown);
  beginShutdown();
  await resumeOrphanedTables(rt);
  assert.equal(routed.mock.callCount(), 0);
});
