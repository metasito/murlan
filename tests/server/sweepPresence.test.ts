// The finished-table sweep disposes a table only on the cluster's word that
// nobody at it is connected; a cluster that did not answer said nothing. A
// table between rounds is the vote deadline's to judge, not the sweep's.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { sweepFinishedTables } from "../../server/game/gamePersistence.ts";
import { armVoteDeadline } from "../../server/game/roundOver.ts";
import { clearRoomTimers, pending } from "../../server/game/gameTimers.ts";
import { activeGames, beginShutdown, __resetShutdown } from "../../server/game/gameRoom.ts";
import { roomWritesLanded } from "../../server/game/roomWriteChain.ts";
import { toEnvelope } from "../../server/game/tableState.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { heldRoom } from "../helpers/heldRoom.ts";
import { startRound } from "../../lib/game/gameEngine.ts";

const ROOM = "sweep-presence-room";
const SEATS = ["Ana", "Besi"].map((name, i) => ({ name, type: "human" as const, id: `player_${i}` }));

function finishedTable() {
  activeGames.set(
    ROOM,
    onlineTable({
      roomId: ROOM,
      playerMap: { 0: "ana", 1: "besi" },
      matchOver: true,
      gameState: { ...startRound(SEATS, "free_for_all"), roundOver: true },
    })
  );
}

afterEach(() => {
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
});

test("a sweep leaves a table between rounds to its vote deadline, though nobody at it is connected", async () => {
  const { rt } = recordingRuntime();
  activeGames.set(
    ROOM,
    onlineTable({ roomId: ROOM, playerMap: { 0: "ana", 1: "besi" }, gameState: { ...startRound(SEATS, "free_for_all"), roundOver: true } })
  );
  armVoteDeadline(rt, ROOM);

  await sweepFinishedTables(rt);

  assert.equal(activeGames.has(ROOM), true, "the sweep disposed a table whose next-round vote was still open");
  assert.ok(pending("voteDeadline", ROOM), "the vote deadline no longer judges the table");
});

test("a sweep disposes a table between rounds nobody is connected to once nothing is left to judge it", async () => {
  const { rt } = recordingRuntime();
  activeGames.set(
    ROOM,
    onlineTable({ roomId: ROOM, playerMap: { 0: "ana", 1: "besi" }, gameState: { ...startRound(SEATS, "free_for_all"), roundOver: true } })
  );

  await sweepFinishedTables(rt);

  assert.equal(activeGames.has(ROOM), false, "a table whose vote deadline had passed without a deal outlived the sweep");
});

test("a sweep once shutdown has begun disposes nothing, so the table's row is left for a peer or the next process", async (t) => {
  const table = onlineTable({ roomId: ROOM, playerMap: { 0: "ana", 1: "besi" }, gameState: { ...startRound(SEATS, "free_for_all"), roundOver: true } });
  const { rows } = useMemoryTableStores(t, { rows: [[ROOM, JSON.parse(JSON.stringify(toEnvelope(table)))]] });
  const { rt } = recordingRuntime({ persist: "real" });
  await heldRoom(t, ROOM);
  activeGames.set(ROOM, table);
  beginShutdown();
  t.after(__resetShutdown);

  await sweepFinishedTables(rt);
  await roomWritesLanded(ROOM);

  assert.equal(activeGames.has(ROOM), true, "a sweep disposed a table its shutdown was keeping");
  assert.ok(rows.has(ROOM), "a sweep deleted the row a peer or the next process restores the table from");
});

test("a sweep disposes a table between rounds with no human left at it", async () => {
  const { rt } = recordingRuntime();
  activeGames.set(ROOM, onlineTable({ roomId: ROOM, playerMap: {}, gameState: { ...startRound(SEATS, "free_for_all"), roundOver: true } }));

  await sweepFinishedTables(rt);

  assert.equal(activeGames.has(ROOM), false, "a table nobody can vote at outlived the sweep");
});

test("a sweep whose presence query fails disposes nothing", async () => {
  const { rt, cluster, sent } = recordingRuntime();
  cluster.down = true;
  finishedTable();

  await sweepFinishedTables(rt);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(activeGames.has(ROOM), true, "a table was disposed because the cluster did not answer");
  assert.deepEqual(sent, [], "the table was told something on a cluster that said nothing");
});

test("a sweep disposes a finished table nobody is connected to, and keeps one somebody is", async () => {
  const { rt, cluster } = recordingRuntime();
  cluster.online = new Set(["besi"]);
  finishedTable();
  await sweepFinishedTables(rt);
  assert.equal(activeGames.has(ROOM), true, "a table was disposed under a connected player");

  cluster.online = new Set();
  await sweepFinishedTables(rt);
  assert.equal(activeGames.has(ROOM), false);
});

test("a swept table's uncommitted round is committed before its row is deleted", async () => {
  const { rt, journal } = recordingRuntime();
  finishedTable();
  activeGames.get(ROOM)!.pendingResults.push({ round: 1 } as never);

  await sweepFinishedTables(rt);

  assert.deepEqual(
    journal.map((e) => (e.kind === "write" ? e.name : e.kind)),
    ["applyPendingResults", "discardGame"]
  );
});

test("a sweep with no finished table asks nobody, and disposes only the finished one among several", async () => {
  let asked = 0;
  const { rt, cluster } = recordingRuntime({
    presence: {
      onlineAmong: async (userIds) => {
        asked++;
        return new Map(userIds.map((u) => [u, cluster.online.has(u)]));
      },
    },
  });
  const OTHER = "sweep-presence-other-room";
  activeGames.set(
    OTHER,
    onlineTable({ roomId: OTHER, playerMap: { 0: "cami" }, gameState: startRound(SEATS, "free_for_all") })
  );

  await sweepFinishedTables(rt);
  assert.equal(asked, 0, "the cluster was asked about a sweep with nothing to dispose");
  assert.equal(activeGames.has(OTHER), true);

  finishedTable();
  await sweepFinishedTables(rt);
  assert.equal(asked, 1);
  assert.equal(activeGames.has(ROOM), false);
  assert.equal(activeGames.has(OTHER), true, "a table still in play was swept because nobody was connected");
  activeGames.delete(OTHER);
});
