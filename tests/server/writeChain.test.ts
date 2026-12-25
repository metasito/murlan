// A table's writes, in the order they were made: a stalled store holds one snapshot in flight and
// one queued however many moves pile up, and a delete or a status write is never replaced or
// overtaken.
import { test, afterEach, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { register } from "@prometheus-io/client";
import "../../server/shared/metrics.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { clearRoomTimers } from "../../server/game/gameTimers.ts";
import { closeTable, disposeGame, stopTables } from "../../server/game/gamePersistence.ts";
import { ownsRoom } from "../../server/game/gameOwnership.ts";
import { activeGameStore } from "../../server/store/activeGameStore.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import type { PersistedEnvelope } from "../../shared/persistedEnvelope.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { heldRoom } from "../helpers/heldRoom.ts";
import { dealtTable } from "../helpers/onlineTable.ts";
import { pendingEntry } from "../helpers/recordRound.ts";
import { scriptLock } from "../helpers/scriptedLock.ts";
import { turns } from "../helpers/turns.ts";
import { logger } from "../../server/shared/logger.ts";

let ROOM = "";

afterEach(() => {
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
});

const table = () => {
  const game = dealtTable(ROOM);
  activeGames.set(ROOM, game);
  return game;
};

/** Marks which snapshot reached the store. */
const stamp = (game: { roundsPlayed: number }, n: number) => void (game.roundsPlayed = n);

/**
 * A live table whose store lists every write in `order` and holds each snapshot open until
 * `landNext`. A room per test: one left with a held write keeps its queue.
 */
function useStalledTable(t: TestContext) {
  useMemoryTableStores(t, { rows: [[ROOM, {}]] });
  const lock = scriptLock(t);
  const pending: (() => void)[] = [];
  const written: PersistedEnvelope[] = [];
  const order: string[] = [];
  t.mock.method(activeGameStore, "write", (_roomId: string, state: PersistedEnvelope) => {
    order.push(`write:${state.match.roundsPlayed}`);
    written.push(state);
    return new Promise<boolean>((resolve) => pending.push(() => resolve(true)));
  });
  t.mock.method(activeGameStore, "remove", async () => {
    order.push("remove");
    return true;
  });
  t.mock.method(roomStore, "updateRoomStatus", async (_roomId: string, status: string) => {
    order.push(`status:${status}`);
  });
  const { rt } = recordingRuntime({ persist: "real" });
  const landNext = () => pending.shift()?.();
  return heldRoom(t, ROOM).then(() => ({ rt, game: table(), order, written, landNext, lock }));
}

test("a hundred snapshots behind a stalled write become one in flight and one queued, the hundredth", async (t) => {
  ROOM = "chain-coalesce";
  const { rt, game, order, written, landNext } = await useStalledTable(t);

  const promises: Promise<unknown>[] = [];
  let resolved = 0;
  for (let move = 1; move <= 100; move++) {
    stamp(game, move);
    promises.push(rt.writers.persistGameState(ROOM, game).then(() => resolved++));
  }
  await turns();
  assert.equal(written.length, 1, "more than one snapshot reached the stalled store");
  assert.equal(resolved, 0);

  landNext();
  await turns();
  assert.equal(written.length, 2);
  assert.equal(written[1].match.roundsPlayed, 100, "the queued write was not the newest snapshot");
  assert.equal(resolved, 1, "a replaced snapshot resolved before its replacement landed");

  landNext();
  await Promise.all(promises);
  assert.equal(resolved, 100);
  assert.deepEqual(order, ["write:1", "write:100"]);
});

test("a delete is never replaced or overtaken, and nothing queued behind it runs first", async (t) => {
  ROOM = "chain-barrier";
  const { rt, game, order, landNext } = await useStalledTable(t);

  stamp(game, 1);
  void rt.writers.persistGameState(ROOM, game);
  stamp(game, 2);
  void rt.writers.persistGameState(ROOM, game);
  const discarded = rt.writers.discardGame(ROOM);
  const after = rt.writers.persistGameState(ROOM, game);

  landNext();
  await turns();
  assert.deepEqual(order, ["write:1", "write:2"], "the delete ran beside the snapshot made before it");
  // Packed as it runs, so what it writes is the table as the delete leaves it.
  stamp(game, 3);
  landNext();
  await discarded;
  await turns();
  assert.deepEqual(order, ["write:1", "write:2", "remove", "write:3"]);
  landNext();
  await after;
});

test("closing a table marks the room after the snapshot before it and deletes the row after both", async (t) => {
  ROOM = "chain-close";
  const { rt, game, order, landNext } = await useStalledTable(t);

  stamp(game, 1);
  void rt.writers.persistGameState(ROOM, game);
  closeTable(rt, ROOM, null);
  await turns();
  assert.deepEqual(order, ["write:1"], "the status write started beside the snapshot before it");

  landNext();
  await turns();
  assert.deepEqual(order, ["write:1", "status:finished", "remove"]);
});

test("a room kept on disposal is handed back only once its queued writes landed", async (t) => {
  ROOM = "chain-dispose-kept";
  const { rt, game, landNext, lock } = await useStalledTable(t);
  let markLands!: () => void;
  t.mock.method(roomStore, "updateRoomStatus", () => new Promise<void>((resolve) => (markLands = resolve)));

  void rt.writers.persistGameState(ROOM, game);
  void rt.writers.updateRoomStatus(ROOM, "finished");
  disposeGame(rt, ROOM, false);
  await turns();
  assert.equal(lock.unlocked.length, 0, "the lock went while a write was still in flight");

  landNext();
  await turns();
  assert.equal(lock.unlocked.length, 0, "the lock went with a write still queued");
  assert.equal(ownsRoom(ROOM), true);
  markLands();
  await turns();
  assert.equal(lock.unlocked.length, 1);
  assert.equal(ownsRoom(ROOM), false);
});

test("a finished round whose row write failed is written before it is committed, never read as committed already", async (t) => {
  ROOM = "chain-final-failed";
  const { rows } = useMemoryTableStores(t, { rows: [[ROOM, {}]] });
  t.mock.method(logger, "error", () => undefined);
  const write = activeGameStore.write;
  let failures = 1;
  t.mock.method(activeGameStore, "write", async (...args: Parameters<typeof write>) => {
    if (failures-- > 0) throw new Error("Query read timeout");
    return write(...args);
  });
  const { rt } = recordingRuntime({ persist: "real" });
  await heldRoom(t, ROOM);
  const game = table();
  const owed = pendingEntry([], "free_for_all", new Date());
  game.pendingResults.push(owed);

  await rt.writers.persistFinalState(ROOM, game);
  assert.deepEqual(rows.get(ROOM), {});
  await rt.writers.applyPendingResults(ROOM, game);
  assert.deepEqual((rows.get(ROOM) as PersistedEnvelope).pendingResults, [owed]);
});

test("stopping the tables waits for the queued snapshot as well as the one in flight", async (t) => {
  ROOM = "chain-stop";
  const { rt, game, order, landNext } = await useStalledTable(t);

  stamp(game, 1);
  void rt.writers.persistGameState(ROOM, game);
  stamp(game, 2);
  void rt.writers.persistGameState(ROOM, game);
  let stopped = false;
  const stopping = stopTables().then(() => (stopped = true));

  landNext();
  await turns();
  assert.equal(stopped, false, "the tables stopped with a snapshot still queued");
  landNext();
  await stopping;
  assert.deepEqual(order, ["write:1", "write:2"]);
});

test("each snapshot that replaces a waiting one adds 1 to coalesced_writes_total", async (t) => {
  ROOM = "chain-coalesced-metric";
  const { rt, game, landNext } = await useStalledTable(t);
  const coalesced = async () => (await register.getSingleMetric("coalesced_writes_total")!.get()).values[0]!.value;
  const before = await coalesced();

  void rt.writers.persistGameState(ROOM, game); // starts at once and is held
  void rt.writers.persistGameState(ROOM, game); // waits
  assert.equal((await coalesced()) - before, 0, "a snapshot that replaced nothing was counted");
  void rt.writers.persistGameState(ROOM, game); // replaces the waiting one
  assert.equal((await coalesced()) - before, 1);

  landNext();
  await turns();
  landNext();
  await turns();
});
