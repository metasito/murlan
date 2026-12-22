// An instance picking up a table nobody holds: what it keeps, what it hands back, and what it tells the caller.
// The lock is Postgres' advisory lock; its answers are scripted here the way ownershipReclaim.test.ts does.
import { test, describe, beforeEach, afterEach, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { applyOrForward, inFlight } from "../../server/game/tableRouter.ts";
import { resumeOrphanedTables } from "../../server/game/tableLifecycle.ts";
import type { TableWriters } from "../../server/game/tableRuntime.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { clearAllTimersForUser, clearRoomTimers } from "../../server/game/gameTimers.ts";
import { claimRoom, closeOwnership, ownershipKey, ownsRoom, releaseRoom, reopenOwnership } from "../../server/game/gameOwnership.ts";
import { activeGameStore } from "../../server/store/activeGameStore.ts";
import { friendStore } from "../../server/store/friendStore.ts";
import { packPersistedState } from "../../shared/persistedEnvelope.ts";
import type { TableActionDraft } from "../../server/game/tableActions.ts";
import type { GameState } from "../../lib/game/gameEngine.ts";
import { eventually } from "../helpers/client.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { pendingEntry } from "../helpers/recordRound.ts";
import { forwardedTo, ownedElsewhere, recordingRuntime } from "../helpers/recordingRuntime.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { aThreePlayed } from "../support/game.ts";
import { scraped } from "../helpers/scrape.ts";

const ROOM = "table-takeover-room";
const keyOf = ownershipKey(ROOM);

/** The lock as Postgres answers it: `elsewhere` rooms are held by another instance; every ask is counted. */
function scriptLock(t: TestContext) {
  const lock = { elsewhere: new Set<string>(), asked: 0, unlocked: [] as string[] };
  t.mock.method(Client.prototype, "connect", async () => {});
  t.mock.method(Client.prototype, "end", async () => {});
  t.mock.method(Client.prototype, "query", async (sql: string, params?: string[]) => {
    if (/pg_locks/.test(sql)) {
      const [high, low] = params!.map(BigInt);
      const key = BigInt.asIntN(64, (high! << 32n) | low!).toString();
      return { rows: lock.elsewhere.has(key) ? [{ current: false, pid: 7, started: "1" }] : [] };
    }
    if (/pg_try_advisory_lock/.test(sql)) {
      lock.asked++;
      return { rows: [{ locked: !lock.elsewhere.has(params![0]!) }] };
    }
    if (/pg_advisory_unlock/.test(sql)) lock.unlocked.push(params![0]!);
    return { rows: [] };
  });
  return lock;
}

beforeEach(() => reopenOwnership({ onRoomLost: () => {}, rows: activeGameStore }));

afterEach(async () => {
  for (const userId of ["ana", "besi"]) clearAllTimersForUser(userId, ROOM);
  clearRoomTimers(ROOM);
  activeGames.delete(ROOM);
  inFlight.clear();
  await closeOwnership();
});

const state = (): GameState => ({
  players: [
    { id: "player_0", name: "Ana", hand: [], type: "human" },
    { id: "player_1", name: "Besi", hand: [], type: "human" },
  ],
  currentTurnIndex: 0,
  lastPlayedCombination: null,
  lastPlayedBy: -1,
  passCount: 0,
  gameMode: "free_for_all",
  roundOver: false,
  finishingOrder: [],
  openingCard: null,
  playedRanks: aThreePlayed(),
  lastMove: { seq: 0, kind: "deal" },
});

const row = (over: Record<string, unknown> = {}) => ({
  ...packPersistedState(
    state(),
    {},
    0,
    "AAAAAA",
    {
      playerMap: { 0: "ana", 1: "besi" },
      scores: {},
      gameMode: "free_for_all",
      matchLength: "match",
      matchTarget: 21,
      maxPlayers: 2,
      roundsPlayed: 0,
      endedByVote: false,
      matchOver: false,
      ladder: null,
      rematchVotes: [],
    },
    { vacatedSeats: [], releasedSeats: [], weakSeats: [], abandonedSeats: [], endMatchVotes: [] }
  ),
  ...over,
});

const resume = (userId = "ana"): TableActionDraft => ({ kind: "resume", roomId: ROOM, userId });
const turnDeadlines = (sent: ReturnType<typeof recordingRuntime>["sent"]) =>
  sent.filter((e) => e.event === "game:turn_deadline").length;

function useInstance(t: TestContext, rows: [string, unknown][] = [[ROOM, row()]], writers: Partial<TableWriters> = {}) {
  const stores = useMemoryTableStores(t, { rows });
  const harness = recordingRuntime({ writers });
  harness.cluster.online.add("ana");
  harness.cluster.online.add("besi");
  return { ...harness, ...stores };
}

describe("an action for a table no instance holds, from a player who sat at it", () => {
  test("is applied here, and the instance keeps the table and its claim", async (t) => {
    const lock = scriptLock(t);
    const { rt, sent } = useInstance(t);
    const takeovers = await scraped("table_takeovers_total");
    assert.deepEqual(await applyOrForward(rt, resume()), { ok: true });
    assert.equal((await scraped("table_takeovers_total")) - takeovers, 1);
    assert.equal(activeGames.get(ROOM)?.roomId, ROOM);
    assert.equal(ownsRoom(ROOM), true);
    assert.deepEqual(lock.unlocked, []);
    assert.equal(turnDeadlines(sent), 1);
  });

  test("sends states that outrank those of the table's owner before", async (t) => {
    scriptLock(t);
    const { rt, sent } = useInstance(t);
    const epochs: number[] = [];
    for (let owner = 0; owner < 2; owner++) {
      sent.length = 0;
      assert.deepEqual(await applyOrForward(rt, { kind: "rejoin", roomId: ROOM, userId: "ana" }), { ok: true });
      const told = sent.find((e) => e.event === "game:state")?.payload as { epoch: number } | undefined;
      assert.ok(told, "the player who came back was sent no state");
      epochs.push(told.epoch);
      clearRoomTimers(ROOM);
      activeGames.delete(ROOM);
      await releaseRoom(ROOM);
    }
    assert.ok(epochs[0]! > 0 && epochs[1]! > epochs[0]!, `the owners' states came at epochs ${epochs.join(", ")}`);
  });

  test("two at once restore it once and are both answered", async (t) => {
    scriptLock(t);
    const { rt, sent } = useInstance(t);
    const [a, b] = await Promise.all([applyOrForward(rt, resume("ana")), applyOrForward(rt, resume("besi"))]);
    assert.deepEqual([a, b], [{ ok: true }, { ok: true }]);
    assert.equal(turnDeadlines(sent), 2);
  });

  test("finds nothing when no row is stored, and hands the claim back", async (t) => {
    const lock = scriptLock(t);
    const { rt } = useInstance(t, []);
    assert.deepEqual(await applyOrForward(rt, resume()), { ok: false, code: "NO_LIVE_GAME" });
    assert.equal(ownsRoom(ROOM), false);
    assert.deepEqual(lock.unlocked, [keyOf]);
    assert.equal(activeGames.has(ROOM), false);
  });

  test("is refused for an account that never sat there, and the claim goes back", async (t) => {
    const lock = scriptLock(t);
    const { rt } = useInstance(t);
    assert.deepEqual(await applyOrForward(rt, resume("stranger")), { ok: false, code: "UNAUTHORIZED" });
    assert.equal(ownsRoom(ROOM), false);
    assert.deepEqual(lock.unlocked, [keyOf]);
    assert.equal(activeGames.has(ROOM), false);
  });

  test("is told the game is no longer valid when its row is of an old shape, and the claim goes back", async (t) => {
    const lock = scriptLock(t);
    const { rt, rows } = useInstance(t, [[ROOM, row({ schemaVersion: 1 })]]);
    assert.deepEqual(await applyOrForward(rt, resume()), { ok: false, code: "GAME_NO_LONGER_VALID" });
    assert.equal(ownsRoom(ROOM), false);
    assert.deepEqual(lock.unlocked, [keyOf]);
    assert.equal(rows.has(ROOM), false);
  });

  test("is left to a newer revision, which keeps the row and is answered as unreachable", async (t) => {
    const lock = scriptLock(t);
    const { rt, rows } = useInstance(t, [[ROOM, row({ schemaVersion: 999 })]]);
    assert.deepEqual(await applyOrForward(rt, resume()), { ok: false, code: "TABLE_UNREACHABLE" });
    assert.equal(ownsRoom(ROOM), false);
    assert.deepEqual(lock.unlocked, [keyOf]);
    assert.equal(rows.has(ROOM), true);
  });

  test("whose row could not be read hands the claim back, so any instance can take it on the next try", async (t) => {
    const lock = scriptLock(t);
    const { rt } = useInstance(t);
    const claim = activeGameStore.claim;
    let failures = 1;
    t.mock.method(activeGameStore, "claim", async (roomId: string) => {
      if (failures-- > 0) throw new Error("Query read timeout");
      return claim(roomId);
    });
    await assert.rejects(applyOrForward(rt, resume()), /Query read timeout/);
    assert.equal(ownsRoom(ROOM), false, "a table nobody plays was kept from every other instance");
    assert.deepEqual(lock.unlocked, [keyOf]);
    assert.deepEqual(await applyOrForward(rt, resume()), { ok: true });
  });
});

describe("a table another instance takes while this one is restoring it", () => {
  /** The ownership session dies during the restore, and the room's lock is another instance's by the reclaim. */
  function loseMidRestore(t: TestContext, lock: ReturnType<typeof scriptLock>) {
    const sessions: Client[] = [];
    t.mock.method(Client.prototype, "connect", async function (this: Client) {
      sessions.push(this);
    });
    const claim = activeGameStore.claim;
    t.mock.method(activeGameStore, "claim", async (roomId: string) => {
      const claimed = await claim(roomId);
      lock.elsewhere.add(keyOf);
      sessions.at(-1)!.emit("error", new Error("Connection terminated unexpectedly"));
      await eventually(() => !ownsRoom(ROOM), "the reclaim to find the room taken");
      return claimed;
    });
  }

  test("is unreachable to its player, not gone", async (t) => {
    const lock = scriptLock(t);
    const { rt } = useInstance(t);
    loseMidRestore(t, lock);
    assert.deepEqual(await applyOrForward(rt, resume()), { ok: false, code: "TABLE_UNREACHABLE" });
    assert.equal(activeGames.has(ROOM), false);
  });

  test("is not dealt over by a start", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rooms: [roomRow], seats: [seats], rows: [[ROOM, row()]] });
    t.mock.method(friendStore, "clearGameInvites", async () => [] as string[]);
    loseMidRestore(t, lock);
    const { rt } = recordingRuntime();
    assert.deepEqual(await applyOrForward(rt, start), { ok: false, code: "TABLE_UNREACHABLE" });
    assert.equal(activeGames.has(ROOM), false);
  });
});

const roomRow: [string, Record<string, unknown>] = [ROOM, { code: "AAAAAA", gameMode: "free_for_all", maxPlayers: 2, status: "waiting", hostUserId: "ana" }];
const seats: [string, { userId: string; seatIndex: number; user: never }[]] = [
  ROOM,
  ["ana", "besi"].map((userId, seatIndex) => ({ userId, seatIndex, user: { id: userId, username: userId } as never })),
];
const start: TableActionDraft = { kind: "startMatch", roomId: ROOM, userId: "ana", fillWithBots: false };

describe("the sweep settling a finished round still owed at a table no instance holds", () => {
  const owing = (over: Record<string, unknown> = {}) => row({ pendingResults: [pendingEntry([], "free_for_all", new Date())], ...over });

  test("has a player who comes back meanwhile wait for it, then restores the table for them", async (t) => {
    const lock = scriptLock(t);
    const committed = Promise.withResolvers<void>();
    const { rt, writes, cluster } = useInstance(t, [[ROOM, owing()]], {
      applyPendingResults: async () => (await committed.promise, { applied: [], held: true }),
    });
    cluster.online.clear();
    const sweeping = resumeOrphanedTables(rt);
    await eventually(() => writes("applyPendingResults").length === 1, "the sweep to commit the round");
    const resumed = applyOrForward(rt, resume());
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(writes("applyPendingResults").length, 1, "the table was restored under the sweep's own claim");

    committed.resolve();
    await sweeping;
    assert.deepEqual(await resumed, { ok: true });
    assert.equal(activeGames.has(ROOM) && ownsRoom(ROOM), true);
    assert.deepEqual([lock.asked, lock.unlocked], [2, [keyOf]]);
  });

  test("leaves a room claimed here to whoever claimed it", async (t) => {
    const lock = scriptLock(t);
    const { rt, writes, cluster } = useInstance(t, [[ROOM, owing()]]);
    cluster.online.clear();
    assert.equal(await claimRoom(ROOM), true);
    await resumeOrphanedTables(rt);
    assert.deepEqual(writes("applyPendingResults"), []);
    assert.equal(ownsRoom(ROOM), true, "the claim a table is being restored under was released");
    assert.deepEqual(lock.unlocked, []);
  });

  test("commits a finished match's last round without bringing the match back", async (t) => {
    scriptLock(t);
    const { rt, writes } = useInstance(t, [[ROOM, owing({ match: { ...row().match, matchOver: true } })]]);
    await resumeOrphanedTables(rt);
    assert.equal(writes("applyPendingResults").length, 1);
    assert.equal(activeGames.has(ROOM), false);
    assert.equal(ownsRoom(ROOM), false);
  });
});

describe("a start at a room no instance holds", () => {
  test("claims the room and deals, keeping the claim", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rooms: [roomRow], seats: [seats] });
    t.mock.method(friendStore, "clearGameInvites", async () => [] as string[]);
    const { rt } = recordingRuntime();
    assert.deepEqual(await applyOrForward(rt, start), { ok: true });
    assert.equal(activeGames.has(ROOM), true);
    assert.equal(ownsRoom(ROOM), true);
    assert.deepEqual(lock.unlocked, []);
  });

  test("that is refused deals nothing and hands the claim back", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rooms: [roomRow], seats: [seats] });
    const { rt } = recordingRuntime();
    assert.deepEqual(await applyOrForward(rt, { ...start, userId: "besi" }), { ok: false, code: "NOT_THE_HOST" });
    assert.equal(activeGames.has(ROOM), false);
    assert.equal(ownsRoom(ROOM), false);
    assert.deepEqual(lock.unlocked, [keyOf]);
  });

  test("over a row a newer revision wrote is refused as unreachable, not dealt over", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rooms: [roomRow], seats: [seats], rows: [[ROOM, row({ schemaVersion: 999 })]] });
    t.mock.method(friendStore, "clearGameInvites", async () => [] as string[]);
    const { rt } = recordingRuntime();
    assert.deepEqual(await applyOrForward(rt, start), { ok: false, code: "TABLE_UNREACHABLE" });
  });
});

describe("a forwarded action nobody answers for", () => {
  const reaction: TableActionDraft = { kind: "reaction", roomId: ROOM, userId: "ana", emoji: "👍" };

  test("with an owner that disowns it and the lock free finds no game, and takes no lock", async (t) => {
    const lock = scriptLock(t);
    const { rt } = recordingRuntime({ peers: ownedElsewhere(() => ({ ok: false, code: "NOT_THIS_INSTANCE" })).peers });
    assert.deepEqual(await applyOrForward(rt, reaction), { ok: false, code: "NO_LIVE_GAME" });
    assert.equal(lock.asked, 0);
  });

  test("with the room held by an instance that cannot be reached is asked again once, after 120 ms, then reported unreachable", async (t) => {
    const lock = scriptLock(t);
    lock.elsewhere.add(keyOf);
    const { peers, asks } = ownedElsewhere(() => "silent");
    const { rt } = recordingRuntime({ peers });
    const pauses: unknown[] = [];
    const real = globalThis.setTimeout;
    t.mock.method(globalThis, "setTimeout", (fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms === 120 || ms === 1_500) {
        pauses.push(ms);
        fn();
        return 0 as unknown as NodeJS.Timeout;
      }
      return real(fn, ms, ...rest);
    });
    assert.deepEqual(await applyOrForward(rt, resume()), { ok: false, code: "TABLE_UNREACHABLE" });
    assert.equal(asks.length, 2);
    assert.deepEqual(pauses, [1_500, 120, 1_500]);
    assert.equal(lock.asked, 0, "a room held elsewhere was asked for");
  });
});

describe("a table whose owner was killed", () => {
  test("is taken over on the first try, without waiting out the grace its last heartbeat still has", async (t) => {
    const lock = scriptLock(t);
    const { rt } = useInstance(t);
    const owner = ownedElsewhere(() => "silent");
    Object.assign(rt.peers, owner.peers, { up: async () => false });
    const pauses: unknown[] = [];
    const real = globalThis.setTimeout;
    t.mock.method(globalThis, "setTimeout", (fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms === 120 || ms === 1_500) {
        pauses.push(ms);
        fn();
        return 0 as unknown as NodeJS.Timeout;
      }
      return real(fn, ms, ...rest);
    });
    assert.deepEqual(await applyOrForward(rt, resume()), { ok: true });
    assert.deepEqual(pauses, [1_500], "more than one try, or main's 5 s ack wait");
    assert.equal(ownsRoom(ROOM), true);
    assert.equal(lock.asked, 1);
  });
});

describe("several actions for a room whose holder cannot be reached", () => {
  test("take turns asking: one question about the room is in flight at a time", async (t) => {
    const lock = scriptLock(t);
    lock.elsewhere.add(keyOf);
    let outstanding = 0;
    let widest = 0;
    const owner = ownedElsewhere(() => {
      widest = Math.max(widest, ++outstanding);
      return { ok: false, code: "NOT_THIS_INSTANCE" };
    });
    const { rt } = recordingRuntime({
      peers: {
        ...owner.peers,
        on: (kind, handler) =>
          owner.peers.on!(kind, (message) => {
            outstanding--;
            return handler(message);
          }),
      },
    });
    const real = globalThis.setTimeout;
    t.mock.method(globalThis, "setTimeout", (fn: () => void, ms?: number, ...rest: unknown[]) =>
      ms === 120 ? (fn(), 0 as unknown as NodeJS.Timeout) : real(fn, ms, ...rest)
    );
    const results = await Promise.all(["ana", "besi", "ana"].map((userId) => applyOrForward(rt, resume(userId))));
    assert.equal(widest, 1, "two actions asked about the room at once");
    for (const result of results) assert.deepEqual(result, { ok: false, code: "TABLE_UNREACHABLE" });
  });
});

describe("the listener for actions other instances forward, at a room this instance is taking over", () => {
  const listener = () => forwardedTo();
  const wire = { id: "w1", kind: "reaction", roomId: ROOM, userId: "ana", emoji: "👍" };

  test("answers once the takeover has put the table in memory", async (t) => {
    scriptLock(t);
    const { ask, sent } = listener();
    assert.equal(await claimRoom(ROOM), true);
    inFlight.set(
      ROOM,
      Promise.resolve().then(() => {
        activeGames.set(
          ROOM,
          onlineTable({ roomId: ROOM, playerMap: { 0: "ana" }, gameState: { players: [{ name: "Ana" }] } as never })
        );
      })
    );
    assert.deepEqual(await ask(wire), { ok: true });
    assert.equal(sent.filter((e) => e.event === "game:reaction").length, 1);
  });

  test("answers that it does not hold the room when the takeover came to nothing", async (t) => {
    scriptLock(t);
    const { ask } = listener();
    assert.equal(await claimRoom(ROOM), true);
    inFlight.set(ROOM, Promise.reject(new Error("restore failed")));
    assert.deepEqual(await ask(wire), { ok: false, code: "NOT_THIS_INSTANCE" });
  });

  test("answers that it does not hold a room it claimed and is not loading", async (t) => {
    scriptLock(t);
    const { ask } = listener();
    assert.equal(await claimRoom(ROOM), true);
    assert.deepEqual(await ask(wire), { ok: false, code: "NOT_THIS_INSTANCE" });
  });

  test("answers that it does not hold a room it has not claimed", async (t) => {
    scriptLock(t);
    const { ask } = listener();
    inFlight.set(ROOM, new Promise(() => {}));
    assert.deepEqual(await ask(wire), { ok: false, code: "NOT_THIS_INSTANCE" });
  });
});

