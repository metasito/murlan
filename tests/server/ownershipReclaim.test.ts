// A lock query that fails says nothing about who holds the lock, so a reclaim that meets one
// keeps the room and asks again rather than disposing a table it may still own.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Client } from "pg";
import {
  claimRoom,
  closeOwnership,
  enterTable,
  forgetOwnerRecords,
  lockHolder,
  recordsToRenew,
  ownerEpochOf,
  ownershipConnected,
  ownsRoom,
  releaseForHandOff,
  releaseRoom,
  releaseRoomAfter,
  reopenOwnership,
  unclaimedRooms,
  writeAsOwner,
} from "../../server/game/gameOwnership.ts";
import { closeDatabase, openDatabase, pool } from "../../server/store/db.ts";
import { activeGameStore } from "../../server/store/activeGameStore.ts";
import { eventually } from "../helpers/client.ts";
import { logger } from "../../server/shared/logger.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { turns } from "../helpers/turns.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";

test("a lock query that throws once does not give the room up", async (t) => {
  const pg = fakePostgres(t);
  const lost = openOwnership(t);
  const asked = () => pg.sent(/pg_try_advisory_lock/).length;

  assert.equal(await claimRoom("reclaim-room"), true);

  pg.fail = /pg_try_advisory_lock/;
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await eventually(() => asked() >= 2, "the reclaim's failed query");
  pg.fail = null;
  const failed = asked();
  await eventually(() => asked() > failed, "the reclaim asking for the lock again after the failed query");

  assert.deepEqual(lost, [], "a failed lock query was read as the room being held elsewhere");
  assert.equal(ownsRoom("reclaim-room"), true);
});

test("a release while the room's delete is pending does not unlock it early", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);
  const unlocks = () => pg.sent(/pg_advisory_unlock/).length;

  assert.equal(await claimRoom("dying-room"), true);
  let deleteLands!: () => void;
  const released = releaseRoomAfter("dying-room", new Promise<void>((r) => (deleteLands = r)));

  await releaseRoom("dying-room");
  assert.equal(unlocks(), 0, "the room was unlocked before its row delete landed");

  deleteLands();
  await released;
  assert.equal(unlocks(), 1);
  assert.equal(ownsRoom("dying-room"), false);
});

test("an earlier pending release does not unlock under a later one", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);
  const unlocks = () => pg.sent(/pg_advisory_unlock/).length;

  assert.equal(await claimRoom("twice-dying-room"), true);
  let firstLands!: () => void;
  let secondLands!: () => void;
  const first = releaseRoomAfter("twice-dying-room", new Promise<void>((r) => (firstLands = r)));
  const second = releaseRoomAfter("twice-dying-room", new Promise<void>((r) => (secondLands = r)));

  firstLands();
  await first;
  assert.equal(unlocks(), 0, "the first release unlocked while the second delete was still pending");
  assert.equal(ownsRoom("twice-dying-room"), true);

  secondLands();
  await second;
  assert.equal(unlocks(), 1);
  assert.equal(ownsRoom("twice-dying-room"), false);
});

test("a close cancels the reclaim still waiting to retry, so it does not reach into the next run", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  openOwnership(t);

  await claimRoom("own-before-close");
  pg.refuseConnect = true;
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();

  await closeOwnership();
  pg.refuseConnect = false;
  reopenOwnership({ onRoomLost: () => {}, rows: activeGameStore });
  assert.equal(await claimRoom("own-after-close"), true);
  const locks = pg.sent(/pg_try_advisory_lock/).length;

  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(pg.sent(/pg_try_advisory_lock/).length, locks, "a retry from before the close ran after it");
});

type Wire = EventEmitter & { ended: number };
type Query = { sql: string; params: unknown[] | undefined; client: Wire };

/**
 * Postgres as ownership sees it: every connection it opens, every statement it sends, and a
 * `lockAnswer` the test sets to say who holds a room. `fail` makes statements matching it throw.
 */
function fakePostgres(t: import("node:test").TestContext) {
  const clients: Wire[] = [];
  const queries: Query[] = [];
  const pg = {
    clients,
    queries,
    connects: 0,
    refuseConnect: false,
    endRejects: false,
    gateConnect: null as Promise<void> | null,
    lockAnswer: (_roomKey: unknown): boolean => true,
    fail: null as RegExp | null,
    /** Whether a backend named by pid is still in `pg_stat_activity`; none are, unless set. */
    alive: (_pid: unknown): boolean => false,
    terminate: (): void => {},
    sent: (re: RegExp) => queries.filter((q) => re.test(q.sql)),
  };
  t.mock.method(Client.prototype, "connect", async function (this: Wire) {
    pg.connects++;
    clients.push(this);
    this.ended = 0;
    await pg.gateConnect;
    if (pg.refuseConnect) throw new Error("connection refused");
  });
  t.mock.method(Client.prototype, "end", async function (this: Wire) {
    this.ended++;
    if (pg.endRejects) throw new Error("already closed");
  });
  t.mock.method(Client.prototype, "query", async function (this: Wire, sql: string, params?: unknown[]) {
    queries.push({ sql, params, client: this });
    if (pg.fail?.test(sql)) throw new Error("query failed");
    if (/pg_terminate_backend/.test(sql)) pg.terminate();
    if (/pg_try_advisory_lock/.test(sql)) return { rows: [{ locked: pg.lockAnswer(params?.[0]) }] };
    if (/pg_backend_pid/.test(sql)) return { rows: [{ pid: 100 + clients.indexOf(this), started: `start-${clients.indexOf(this)}` }] };
    if (/^SELECT pid FROM pg_stat_activity/.test(sql)) return { rows: pg.alive(params?.[0]) ? [{ pid: params?.[0] }] : [] };
    return { rows: [] };
  });
  return pg;
}

const settle = () => turns(50);

function openOwnership(t: import("node:test").TestContext, lost: string[] = []) {
  reopenOwnership({ onRoomLost: (roomId) => lost.push(roomId), rows: activeGameStore });
  t.after(() => closeOwnership());
  return lost;
}

test("a room taken is not asked for again, and one release hands it back to be claimed again", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);

  assert.equal(await claimRoom("own-twice"), true);
  assert.equal(await claimRoom("own-twice"), true);
  assert.equal(pg.sent(/pg_try_advisory_lock/).length, 1, "a room already held was asked for again");

  await releaseRoom("own-twice");
  assert.equal(ownsRoom("own-twice"), false);
  assert.equal(pg.sent(/pg_advisory_unlock/).length, 1);
  await releaseRoom("own-twice");
  assert.equal(pg.sent(/pg_advisory_unlock/).length, 1, "a room not held was unlocked");

  assert.equal(await claimRoom("own-twice"), true);
  assert.equal(ownsRoom("own-twice"), true);
});

test("a room held elsewhere is refused and not owned, and is asked for again next time", async (t) => {
  const pg = fakePostgres(t);
  pg.lockAnswer = () => false;
  openOwnership(t);

  assert.equal(await claimRoom("own-elsewhere"), false);
  assert.equal(ownsRoom("own-elsewhere"), false);
  assert.equal(await claimRoom("own-elsewhere"), false);
  assert.equal(pg.sent(/pg_try_advisory_lock/).length, 2);

  pg.lockAnswer = () => true;
  assert.equal(await claimRoom("own-elsewhere"), true);
});

test("a lock and its unlock name the same room, and two rooms name different ones", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);

  await claimRoom("own-key-a");
  await claimRoom("own-key-b");
  await releaseRoom("own-key-a");

  const [lockA, lockB] = pg.sent(/pg_try_advisory_lock/).map((q) => q.params?.[0]);
  const [unlockA] = pg.sent(/pg_advisory_unlock/).map((q) => q.params?.[0]);
  assert.notEqual(lockA, lockB);
  assert.equal(unlockA, lockA);
});

test("a database that cannot be reached refuses the claim, and the next claim tries the connection again", async (t) => {
  const pg = fakePostgres(t);
  pg.refuseConnect = true;
  openOwnership(t);

  assert.equal(await claimRoom("own-down"), false);
  assert.equal(ownsRoom("own-down"), false);
  assert.equal(pg.clients[0].ended, 1, "the connection that failed was left open");
  assert.equal(ownershipConnected(), false);

  pg.refuseConnect = false;
  assert.equal(await claimRoom("own-down"), true);
  assert.equal(pg.connects, 2);
  assert.equal(ownershipConnected(), true);
});

test("a lock query that fails refuses the claim", async (t) => {
  const pg = fakePostgres(t);
  pg.fail = /pg_try_advisory_lock/;
  openOwnership(t);

  assert.equal(await claimRoom("own-query-fails"), false);
  assert.equal(ownsRoom("own-query-fails"), false);
});

test("a server that refuses the keepalive settings still lets the room be claimed", async (t) => {
  const pg = fakePostgres(t);
  pg.fail = /tcp_keepalives/;
  openOwnership(t);

  assert.equal(await claimRoom("own-keepalive"), true);
  assert.equal(ownsRoom("own-keepalive"), true);
  assert.equal(pg.clients[0].ended, 0);
});

test("one connection serves every room, and claims racing its opening share it", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);

  const claims = await Promise.all([claimRoom("own-share-a"), claimRoom("own-share-b")]);
  assert.deepEqual(claims, [true, true]);
  await claimRoom("own-share-c");
  assert.equal(pg.connects, 1);
});

test("a close that lands while the connection is opening leaves nothing open and refuses the claim", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  let opened!: () => void;
  pg.gateConnect = new Promise<void>((resolve) => (opened = resolve));
  openOwnership(t);

  const claim = claimRoom("own-closing");
  await settle();
  const closing = closeOwnership();
  opened();
  await closing;

  assert.equal(await claim, false);
  assert.equal(ownsRoom("own-closing"), false);
  assert.equal(pg.clients[0].ended, 1, "the connection that arrived after the close was left open");
  t.mock.timers.tick(60_000);
  assert.equal(pg.sent(/SELECT 1/).length, 0, "a connection the close refused went on checking in");
});

test("a close ends the connection once, stops the heartbeat, and a reopened ownership claims again", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  openOwnership(t);

  await claimRoom("own-close");
  await closeOwnership();
  assert.equal(pg.clients[0].ended, 1);
  assert.equal(ownsRoom("own-close"), false);
  t.mock.timers.tick(60_000);
  assert.equal(pg.sent(/SELECT 1/).length, 0, "the heartbeat outlived the close");

  assert.equal(await claimRoom("own-close"), false, "a closed ownership granted a claim");

  reopenOwnership({ onRoomLost: () => {}, rows: activeGameStore });
  assert.equal(await claimRoom("own-close"), true);
  assert.equal(pg.connects, 2);
});

test("a connection that will not close does not fail the close", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);

  await claimRoom("own-close-fails");
  pg.endRejects = true;
  await closeOwnership();
  assert.equal(ownsRoom("own-close-fails"), false);
});

test("a heartbeat that goes unanswered gives up a room held elsewhere once, and keeps one still held", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const lost = openOwnership(t);

  await claimRoom("own-beat-kept");
  await claimRoom("own-beat-taken");
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(pg.sent(/SELECT 1/).length, 1, "the heartbeat did not check the connection");
  assert.deepEqual(lost, []);
  t.mock.timers.tick(15_000);
  assert.equal(pg.sent(/SELECT 1/).length, 2, "the heartbeat stopped after one check");

  pg.fail = /SELECT 1/;
  pg.lockAnswer = (key) => key !== pg.sent(/pg_try_advisory_lock/)[1].params?.[0];
  t.mock.timers.tick(15_000);
  await settle();
  pg.fail = null;

  assert.deepEqual(lost, ["own-beat-taken"]);
  assert.equal(ownsRoom("own-beat-taken"), false);
  assert.equal(ownsRoom("own-beat-kept"), true);
  assert.equal(pg.clients[0].ended, 1, "the dead connection was not closed");
  assert.equal(pg.clients[1].ended, 0);

  const beats = pg.sent(/SELECT 1/).filter((q) => q.client === pg.clients[0]).length;
  t.mock.timers.tick(30_000);
  assert.equal(
    pg.sent(/SELECT 1/).filter((q) => q.client === pg.clients[0]).length,
    beats,
    "the dead connection kept its heartbeat"
  );
});

test("a connection lost twice over, or a dead one reporting late, is reclaimed once", async (t) => {
  const pg = fakePostgres(t);
  pg.endRejects = true;
  const lost = openOwnership(t);

  await claimRoom("own-lost-once");
  pg.lockAnswer = () => false;
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();

  assert.deepEqual(lost, ["own-lost-once"]);
  assert.equal(ownsRoom("own-lost-once"), false);
  assert.equal(await claimRoom("own-lost-once"), false);
});

test("an error from a connection already replaced leaves the live one alone", async (t) => {
  const pg = fakePostgres(t);
  const lost = openOwnership(t);

  await claimRoom("own-stale");
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  assert.equal(pg.clients.length, 2);

  const locks = pg.sent(/pg_try_advisory_lock/).length;
  pg.clients[0].emit("error", new Error("late"));
  await settle();

  assert.equal(pg.clients[1].ended, 0, "a stale error closed the live connection");
  assert.equal(pg.sent(/pg_try_advisory_lock/).length, locks, "a stale error started another reclaim");
  assert.deepEqual(lost, []);
  assert.equal(ownsRoom("own-stale"), true);
});

test("a reclaim that cannot reach Postgres keeps the room and asks again in a second", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const lost = openOwnership(t);

  await claimRoom("own-retry");
  pg.refuseConnect = true;
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  const attempts = pg.connects;
  assert.deepEqual(lost, []);
  assert.equal(ownsRoom("own-retry"), true);

  pg.refuseConnect = false;
  pg.lockAnswer = () => false;
  t.mock.timers.tick(1_000);
  await settle();

  assert.equal(pg.connects, attempts + 1, "the reclaim did not try again");
  assert.deepEqual(lost, ["own-retry"]);
  assert.equal(ownsRoom("own-retry"), false);
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(pg.connects, attempts + 1, "a reclaim that settled went on retrying");
});

test("a room whose delete fails is still handed back, and claims on it are refused until then", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);

  assert.equal(await claimRoom("own-after"), true);
  let settledAt!: () => void;
  const released = releaseRoomAfter("own-after", new Promise<void>((_, reject) => (settledAt = () => reject(new Error("delete failed")))));
  assert.equal(await claimRoom("own-after"), false, "a claim landed while the delete was pending");

  settledAt();
  await released;
  assert.equal(pg.sent(/pg_advisory_unlock/).length, 1);
  assert.equal(await claimRoom("own-after"), true);
});

test("a release that cannot reach Postgres, or is refused by it, still lets go of the room", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);

  await claimRoom("own-unlock-fails");
  pg.fail = /pg_advisory_unlock/;
  await releaseRoom("own-unlock-fails");
  assert.equal(ownsRoom("own-unlock-fails"), false);

  await claimRoom("own-no-connection");
  pg.refuseConnect = true;
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  await releaseRoom("own-no-connection");
  assert.equal(ownsRoom("own-no-connection"), false);
  await closeOwnership();
});

test("a game in memory is unclaimed until its room is claimed, and again once it is released", async (t) => {
  fakePostgres(t);
  openOwnership(t);
  activeGames.set("own-memory", onlineTable({ roomId: "own-memory" }));
  t.after(() => activeGames.delete("own-memory"));

  assert.deepEqual(unclaimedRooms(), ["own-memory"]);
  await claimRoom("own-memory");
  assert.deepEqual(unclaimedRooms(), []);
  await releaseRoom("own-memory");
  assert.deepEqual(unclaimedRooms(), ["own-memory"]);
});

test("the connection asks for quick keepalives before it takes a lock, and bounds every query", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);

  await claimRoom("own-config");

  const sent = pg.queries.map((q) => q.sql);
  const keepalives = sent.findIndex((sql) => /tcp_keepalives_idle/.test(sql) && /tcp_keepalives_count/.test(sql));
  assert.ok(keepalives !== -1, "no keepalive settings were sent");
  assert.ok(keepalives < sent.findIndex((sql) => /pg_try_advisory_lock/.test(sql)));
  const { query_timeout, statement_timeout } = (pg.clients[0] as unknown as { connectionParameters: Record<string, unknown> })
    .connectionParameters;
  assert.ok(Number(query_timeout) > 0, "a query on a half-open socket would hang");
  assert.ok(Number(statement_timeout) > 0);
});

test("a reclaim that finds every room still held does not come back for them", async (t) => {
  useMemoryTableStores(t, { rows: [["own-all-held", {}]] });
  const epochs = t.mock.method(activeGameStore, "epochOf");
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const lost = openOwnership(t);

  await claimRoom("own-all-held");
  assert.equal((await enterTable("own-all-held")).held, true);
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  const locks = pg.sent(/pg_try_advisory_lock/).length;
  assert.equal(locks, 2);

  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(pg.sent(/pg_try_advisory_lock/).length, locks, "a settled reclaim asked again");
  assert.equal(epochs.mock.callCount(), 1, "a settled reclaim reads the rows every second");
  assert.deepEqual(lost, []);
});

test("a table runtime that loses its room drops the table from memory and leaves its row to the new owner", async (t) => {
  const pg = fakePostgres(t);
  const { writes } = recordingRuntime();
  t.after(() => closeOwnership());
  activeGames.set("own-runtime-lost", onlineTable({ roomId: "own-runtime-lost" }));
  t.after(() => activeGames.delete("own-runtime-lost"));

  await claimRoom("own-runtime-lost");
  pg.lockAnswer = () => false;
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();

  assert.equal(ownsRoom("own-runtime-lost"), false);
  assert.equal(activeGames.has("own-runtime-lost"), false, "the table kept playing a room claimed elsewhere");
  assert.deepEqual(writes("discardGame"), [], "the new owner's row was deleted");
});

test("a reconnect ends the session it replaced before it asks for any lock", async (t) => {
  const pg = fakePostgres(t);
  const lost = openOwnership(t);

  assert.equal(await claimRoom("own-replaced"), true);
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await eventually(() => pg.sent(/pg_try_advisory_lock/).length >= 2, "the reclaim asking for the lock");

  const onNew = pg.queries.filter((q) => q.client === pg.clients[1]).map((q) => q.sql);
  const ended = pg.queries.find((q) => q.client === pg.clients[1] && /pg_terminate_backend/.test(q.sql));
  assert.deepEqual(ended?.params, [100, "start-0"], "the replaced session was not the one ended");
  assert.ok(
    onNew.findIndex((sql) => /pg_terminate_backend/.test(sql)) < onNew.findIndex((sql) => /pg_try_advisory_lock/.test(sql)),
    "the lock was asked for while the replaced session could still hold it"
  );
  assert.deepEqual(lost, []);
  assert.equal(ownsRoom("own-replaced"), true);
});

test("a lock refused while the replaced session lingers is asked again, and given up once that session is gone", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const lost = openOwnership(t);
  assert.equal(await claimRoom("own-lingering"), true);
  let lingering = true;
  pg.alive = () => lingering;
  pg.lockAnswer = () => false;

  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  for (let i = 0; i < 40; i++) {
    t.mock.timers.tick(100);
    await settle();
  }
  assert.ok(pg.sent(/pg_try_advisory_lock/).length >= 2, "the reclaim never asked for the lock");
  assert.deepEqual(lost, [], "a lock the replaced session may hold was read as held elsewhere");
  assert.equal(ownsRoom("own-lingering"), true);

  lingering = false;
  for (let i = 0; i < 40 && lost.length === 0; i++) {
    t.mock.timers.tick(100);
    await settle();
  }
  assert.deepEqual(lost, ["own-lingering"]);
});

test("a claim made while the replaced session is leaving waits for it, and is granted", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  openOwnership(t);
  assert.equal(await claimRoom("own-leaving"), true);
  let lingering = true;
  pg.alive = () => lingering;
  pg.lockAnswer = () => !lingering;
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));

  const claim = claimRoom("own-leaving-next");
  for (let i = 0; i < 6; i++) {
    lingering = i < 3;
    await settle();
    t.mock.timers.tick(100);
  }
  assert.equal(await claim, true, "a room nobody else holds was refused while this process's old session closed");
  assert.equal(ownsRoom("own-leaving"), true);
});

describe("who holds a room's lock", () => {
  type Row = { pid: number; started: string; current: boolean };
  const held = (pid: number, started: string): Row[] => [{ pid, started, current: false }];

  before(openDatabase);
  after(async () => void (await closeDatabase()));

  /** The app pool answering with the rows set on it, apart from the ownership connection. */
  function appPool(t: import("node:test").TestContext) {
    const app = { rows: [] as Row[], down: false };
    t.mock.method(pool(), "query", async () => {
      if (app.down) throw new Error("Query read timeout");
      return { rows: app.rows };
    });
    return app;
  }

  test("is read on the app pool, and named by the backend's pid and start together", async (t) => {
    const app = appPool(t);
    const pg = fakePostgres(t);
    openOwnership(t);
    assert.equal(await claimRoom("holder-known"), true);

    for (const [what, rows, holder] of [
      ["no session", [], "free"],
      ["this process's session", held(100, "start-0"), "mine"],
      ["its pid, since given to another session", held(100, "start-9"), "elsewhere"],
      ["another session started in the same instant", held(999, "start-0"), "elsewhere"],
    ] as const) {
      app.rows = [...rows];
      assert.equal(await lockHolder("holder-known"), holder, what);
    }
    app.down = true;
    assert.equal(await lockHolder("holder-known"), "unreachable");
    assert.equal(pg.sent(/pg_locks/).length, 0, "a probe queued ahead of the claims on the ownership connection");
  });

  test("is this process while a session it dropped has not left Postgres", async (t) => {
    const app = appPool(t);
    const pg = fakePostgres(t);
    t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
    openOwnership(t);
    assert.equal(await claimRoom("holder-dropped"), true);
    pg.alive = () => true;
    pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
    await settle();

    app.rows = held(100, "start-0");
    assert.equal(await lockHolder("holder-dropped"), "mine");
    app.rows = held(999, "start-9");
    assert.equal(await lockHolder("holder-dropped"), "elsewhere");
  });
});

test("who holds a room's lock is read on the ownership connection while the app pool is not open", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);
  assert.equal(await claimRoom("holder-poolless"), true);
  assert.equal(await lockHolder("holder-poolless"), "mine");
  assert.equal(pg.sent(/pg_locks/).length, 1);
});

test("a reclaim that finds the row at another claim's epoch gives the room up once; one at its own keeps it", async (t) => {
  const { epochs } = useMemoryTableStores(t, { rows: [["own-moved", {}], ["own-stayed", {}]] });
  const pg = fakePostgres(t);
  const lost = openOwnership(t);
  for (const room of ["own-moved", "own-stayed"]) {
    assert.equal(await claimRoom(room), true);
    assert.equal((await enterTable(room)).held, true);
  }
  const stayedAt = epochs.get("own-stayed");
  epochs.set("own-moved", 99);

  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await eventually(() => pg.sent(/pg_try_advisory_lock/).length >= 4, "the reclaim asking for both locks");
  await settle();

  assert.deepEqual(lost, ["own-moved"]);
  assert.equal(ownsRoom("own-moved"), false);
  assert.equal(ownsRoom("own-stayed"), true);
  assert.equal(
    pg.sent(/pg_advisory_unlock/).filter((q) => q.client === pg.clients[1]).length,
    1,
    "the lock retaken for a room that moved was kept"
  );
  assert.equal(epochs.get("own-stayed"), stayedAt, "a reclaim moved an epoch");
});

test("reclaims that overlap on one session ask for each lock once", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  openOwnership(t);
  assert.equal(await claimRoom("own-overlap"), true);

  pg.fail = /pg_try_advisory_lock/;
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  pg.fail = null;

  let lingering = true;
  pg.alive = () => lingering;
  pg.clients[1].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  t.mock.timers.tick(1_000);
  await settle();
  lingering = false;
  for (let i = 0; i < 40; i++) {
    t.mock.timers.tick(100);
    await settle();
  }

  const onThird = pg.sent(/pg_try_advisory_lock/).filter((q) => q.client === pg.clients[2]);
  assert.equal(onThird.length, 1, "two reclaims took one lock twice on one session, so one unlock cannot free it");
  assert.equal(ownsRoom("own-overlap"), true);
});

test("a connection that cannot name its own backend still connects", async (t) => {
  const pg = fakePostgres(t);
  pg.fail = /pg_backend_pid/;
  openOwnership(t);

  assert.equal(await claimRoom("own-nameless"), true);
  assert.equal(pg.connects, 1);
  assert.equal(pg.clients[0].ended, 0);
});

test("a server that refuses to end the dropped session is reported once, as such", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const errors = t.mock.method(logger, "error", () => undefined);
  const lost = openOwnership(t);
  assert.equal(await claimRoom("own-unterminable"), true);
  pg.alive = () => true;
  pg.lockAnswer = () => false;
  pg.terminate = () => {
    throw Object.assign(new Error("permission denied to terminate process"), { code: "42501" });
  };

  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  for (let i = 0; i < 100; i++) {
    t.mock.timers.tick(100);
    await settle();
  }

  assert.ok(pg.sent(/pg_terminate_backend/).length >= 2, "the reclaim never asked twice");
  const refusals = errors.mock.calls.filter((c) => /not allowed to end/.test(String(c.arguments[1])));
  assert.equal(refusals.length, 1, "the refusal was not reported, or reported on every attempt");
  assert.deepEqual(lost, []);
});

test("a room is kept while the session that may hold its lock cannot be ended", async (t) => {
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const lost = openOwnership(t);
  assert.equal(await claimRoom("own-unended"), true);
  pg.lockAnswer = () => false;
  pg.fail = /pg_terminate_backend/;

  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  assert.deepEqual(lost, [], "a lock the dropped session may hold was read as held elsewhere");
  assert.equal(ownsRoom("own-unended"), true);

  pg.fail = null;
  t.mock.timers.tick(1_000);
  await settle();
  assert.deepEqual(lost, ["own-unended"]);
});

test("a reclaim that cannot read the row's epoch keeps the room, and reads it again in a second", async (t) => {
  const { epochs } = useMemoryTableStores(t, { rows: [["own-unread", {}]] });
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const lost = openOwnership(t);
  assert.equal(await claimRoom("own-unread"), true);
  assert.equal((await enterTable("own-unread")).held, true);
  epochs.set("own-unread", 99);
  t.mock.method(
    activeGameStore,
    "epochOf",
    async () => {
      throw new Error("pool down");
    },
    { times: 1 }
  );

  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  assert.deepEqual(lost, []);
  assert.equal(ownsRoom("own-unread"), true);

  t.mock.timers.tick(1_000);
  await settle();
  assert.deepEqual(lost, ["own-unread"], "the table another claim entered was never given up");
});

test("a room released while its row is being entered is not held, whatever the entry answers", async (t) => {
  useMemoryTableStores(t, { rows: [["own-left", {}]] });
  fakePostgres(t);
  openOwnership(t);
  assert.equal(await claimRoom("own-left"), true);

  const entering = enterTable("own-left");
  await releaseRoom("own-left");
  assert.deepEqual(await entering, { held: false });

  assert.equal(await claimRoom("own-left"), true);
  assert.equal(ownerEpochOf("own-left"), null, "a later claim took the epoch of the one released");
});

test("a table is not written before its claim has entered the row", async (t) => {
  fakePostgres(t);
  const lost = openOwnership(t);
  assert.equal(await claimRoom("own-unentered"), true);

  let writes = 0;
  const wrote = await writeAsOwner("own-unentered", async () => ++writes > 0);

  assert.equal(wrote, false);
  assert.equal(writes, 0);
  assert.deepEqual(lost, []);
});

test("a write that finds another claim's row gives the room up and unlocks it", async (t) => {
  useMemoryTableStores(t, { rows: [["own-outwritten", {}]] });
  const pg = fakePostgres(t);
  const lost = openOwnership(t);
  assert.equal(await claimRoom("own-outwritten"), true);
  assert.equal((await enterTable("own-outwritten")).held, true);

  assert.equal(await writeAsOwner("own-outwritten", async () => false), false);

  assert.deepEqual(lost, ["own-outwritten"]);
  assert.equal(ownsRoom("own-outwritten"), false);
  assert.equal(pg.sent(/pg_advisory_unlock/).length, 1, "the lock was kept on a room given up");
});

test("a write refused under a claim since released does not end the claim made after it", async (t) => {
  useMemoryTableStores(t, { rows: [["own-reclaimed", {}]] });
  const pg = fakePostgres(t);
  const lost = openOwnership(t);
  assert.equal(await claimRoom("own-reclaimed"), true);
  assert.equal((await enterTable("own-reclaimed")).held, true);
  const refused = Promise.withResolvers<boolean>();
  const writing = writeAsOwner("own-reclaimed", () => refused.promise);
  await releaseRoom("own-reclaimed");
  assert.equal(await claimRoom("own-reclaimed"), true);

  refused.resolve(false);
  assert.equal(await writing, false);
  assert.equal(ownsRoom("own-reclaimed"), true);
  assert.deepEqual(lost, []);
  assert.equal(pg.sent(/pg_advisory_unlock/).length, 1);
});

test("an entry that failed is tried again by the next", async (t) => {
  useMemoryTableStores(t, { rows: [["own-reentered", {}]] });
  fakePostgres(t);
  openOwnership(t);
  assert.equal(await claimRoom("own-reentered"), true);
  t.mock.method(
    activeGameStore,
    "claim",
    async () => {
      throw new Error("pool down");
    },
    { times: 1 }
  );

  await assert.rejects(enterTable("own-reentered"), /pool down/);
  assert.equal((await enterTable("own-reentered")).held, true);
});

test("a reclaim keeps a table whose row is gone, and a room claimed but not entered", async (t) => {
  const { rows } = useMemoryTableStores(t, { rows: [["own-rowless", {}], ["own-probed", {}]] });
  const pg = fakePostgres(t);
  const lost = openOwnership(t);
  assert.equal(await claimRoom("own-rowless"), true);
  assert.equal((await enterTable("own-rowless")).held, true);
  assert.equal(await claimRoom("own-probed"), true);
  rows.delete("own-rowless");

  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();

  assert.equal(pg.sent(/pg_try_advisory_lock/).length, 4, "the reclaim did not ask for both locks");
  assert.deepEqual(lost, []);
});

test("a session lost while a reclaim walks the rooms has every lock taken again on the next", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);
  assert.equal(await claimRoom("own-walk-a"), true);
  assert.equal(await claimRoom("own-walk-b"), true);
  const [a, b] = pg.sent(/pg_try_advisory_lock/).map((q) => q.params?.[0]);
  pg.lockAnswer = (key) => {
    if (key === b && pg.clients.length === 2) pg.clients[1].emit("error", new Error("Connection terminated unexpectedly"));
    return true;
  };

  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();

  const onThird = pg.sent(/pg_try_advisory_lock/).filter((q) => q.client === pg.clients[2]);
  assert.deepEqual(onThird.map((q) => q.params?.[0]).sort(), [a, b].sort(), "a room is played with its lock on a dead session");
});

test("a room released while a reclaim walks the rooms is not locked again", async (t) => {
  const pg = fakePostgres(t);
  openOwnership(t);
  assert.equal(await claimRoom("own-walk-kept"), true);
  assert.equal(await claimRoom("own-walk-released"), true);
  const released = pg.sent(/pg_try_advisory_lock/)[1].params?.[0];
  pg.lockAnswer = () => {
    void releaseRoom("own-walk-released");
    return true;
  };

  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();

  assert.equal(ownsRoom("own-walk-kept"), true);
  assert.equal(pg.sent(/pg_try_advisory_lock/).filter((q) => q.params?.[0] === released).length, 1, "nothing is left to unlock it");
});

test("a room is not handed off before it is entered, while its row is being deleted, or during a reclaim", async (t) => {
  useMemoryTableStores(t, { rows: [["own-offered", {}]] });
  const pg = fakePostgres(t);
  openOwnership(t);
  assert.equal(await claimRoom("own-offered"), true);
  assert.equal(await releaseForHandOff("own-offered"), null, "not entered");

  assert.equal((await enterTable("own-offered")).held, true);
  const offers: Promise<unknown>[] = [];
  pg.lockAnswer = () => {
    offers.push(releaseForHandOff("own-offered"));
    return true;
  };
  const epochOf = activeGameStore.epochOf;
  t.mock.method(activeGameStore, "epochOf", (roomId: string) => {
    offers.push(releaseForHandOff("own-offered"));
    return epochOf(roomId);
  }, { times: 1 });
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  assert.deepEqual(await Promise.all(offers), [null, null], "while its lock is retaken, and while its epoch is read after");

  let deleted!: () => void;
  const released = releaseRoomAfter("own-offered", new Promise<void>((resolve) => (deleted = resolve)));
  assert.equal(await releaseForHandOff("own-offered"), null, "while its row is being deleted");
  assert.equal(pg.sent(/pg_advisory_unlock/).length, 0);
  deleted();
  await released;
});

for (const [answer, fail, asks] of [
  ["fails", /pg_advisory_unlock/, 0],
  ["finds no lock to release", null, 1],
] as const) {
  test(`a hand-off whose unlock ${answer} keeps the room`, async (t) => {
    useMemoryTableStores(t, { rows: [["own-unhanded", {}]] });
    const pg = fakePostgres(t);
    const lost = openOwnership(t);
    assert.equal(await claimRoom("own-unhanded"), true);
    assert.equal((await enterTable("own-unhanded")).held, true);
    const asked = pg.sent(/pg_try_advisory_lock/).length;

    pg.fail = fail;
    assert.equal(await releaseForHandOff("own-unhanded"), null, "a room whose lock may not be free was offered");
    await settle();

    assert.equal(ownsRoom("own-unhanded"), true);
    assert.deepEqual(lost, []);
    assert.equal(pg.sent(/pg_try_advisory_lock/).length - asked, asks);
  });
}

test("a heartbeat renews only records of rooms locked on its own session, and none once they are forgotten", async (t) => {
  useMemoryTableStores(t, { rows: [["own-renewed", {}]] });
  const pg = fakePostgres(t);
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  openOwnership(t);
  assert.equal(await claimRoom("own-only-claimed"), true);
  assert.equal(await claimRoom("own-renewed"), true);
  assert.equal((await enterTable("own-renewed")).held, true);
  assert.deepEqual(recordsToRenew(pg.clients[0] as unknown as Client).map(([room]) => room), ["own-renewed"]);

  pg.fail = /pg_try_advisory_lock/;
  pg.clients[0].emit("error", new Error("Connection terminated unexpectedly"));
  await settle();
  assert.equal(ownsRoom("own-renewed"), true);
  assert.deepEqual(recordsToRenew(pg.clients[1] as unknown as Client), [], "a claim not yet retaken was renewed");

  pg.fail = null;
  t.mock.timers.tick(1_000);
  await settle();
  assert.deepEqual(recordsToRenew(pg.clients[1] as unknown as Client).map(([room]) => room), ["own-renewed"]);

  await forgetOwnerRecords();
  assert.deepEqual(recordsToRenew(pg.clients[1] as unknown as Client), [], "a forgotten record would be put back");
});
