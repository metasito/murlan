// A process on its way out handing its tables to a live peer: where each room's intents go after.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { duelRow } from "../helpers/duelRow.ts";
import { scriptLock } from "../helpers/scriptedLock.ts";
import { applyOrForward, inFlight, TABLE_ANSWER, TABLE_ASK } from "../../server/game/tableRouter.ts";
import { HAND_OFF, HAND_OFF_ANSWER } from "../../server/game/tableHandOff.ts";
import { activeGames, __resetShutdown, beginShutdown } from "../../server/game/gameRoom.ts";
import { queueBarrier } from "../../server/game/roomWriteChain.ts";
import { clearAllTimersForUser, clearRoomTimers, pending, usersInLobbyGrace, seatKey } from "../../server/game/gameTimers.ts";
import { closeOwnership, ownershipKey, ownsRoom, releaseRoom, reopenOwnership } from "../../server/game/gameOwnership.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { activeGameStore } from "../../server/store/activeGameStore.ts";
import type { TableAction } from "../../server/game/tableActions.ts";
import type { InstanceHandler, InstanceMessage } from "../../server/store/instanceInbox.ts";
import type { Peers } from "../../server/game/tableRuntime.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock } from "../helpers/fakeClock.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { scraped } from "../helpers/scrape.ts";
import { eventually } from "../helpers/client.ts";
import { useMemoryTableStores } from "../helpers/memoryTableStores.ts";
import { pendingEntry } from "../helpers/recordRound.ts";
import { resumeOrphanedTables } from "../../server/game/tableLifecycle.ts";
import { card, seat } from "../support/game.ts";
import { turns } from "../helpers/turns.ts";

let rooms = 0;
let room = "";

beforeEach(() => {
  room = `table-hand-off-room-${++rooms}`;
  reopenOwnership({ onRoomLost: () => {}, rows: activeGameStore });
});

afterEach(async () => {
  for (const userId of ["ana", "besi"]) clearAllTimersForUser(userId, room);
  clearRoomTimers(room);
  activeGames.delete(room);
  inFlight.clear();
  await closeOwnership();
});

const dealt = () => [
  seat(0, [card("4", "hearts"), card("9", "hearts")], { name: "Ana" }),
  seat(1, [card("5", "clubs"), card("J", "clubs")], { name: "Besi" }),
];

/**
 * This instance owning the room, with `live` peers: each claims an offered table as `claims` says
 * (`gone` refuses the offer, `refuses` answers that it did not claim, `silent` never answers), and answers every intent forwarded to it ok.
 * `forward` is another instance forwarding an intent here; it resolves on what that is answered.
 */
async function owningWith(
  live: string[],
  claims: (peer: string) => "claims" | "gone" | "refuses" | "silent",
  claimAfter: number | Promise<void> = 0,
  peers: Partial<Peers> = {}
) {
  const handlers = new Map<string, InstanceHandler>();
  const offers: string[] = [];
  const offered: TableAction[] = [];
  const asks: { to: string; action: TableAction }[] = [];
  const reply = (kind: string, message: InstanceMessage) => setImmediate(() => void handlers.get(kind)?.(message));
  const forwards = new Map<unknown, (outcome: unknown) => void>();
  const forward = (action: TableAction) =>
    new Promise<unknown>((resolve) => {
      forwards.set(action.id, resolve);
      void handlers.get(TABLE_ASK)?.({ kind: TABLE_ASK, from: "asker-instance", ask: action.id, action });
    });
  const harness = recordingRuntime({
    peers: {
      on: (kind, handler) => void handlers.set(kind, handler),
      live: async () => live,
      offer: async (to, message) => {
        assert.equal(message.kind, HAND_OFF);
        offers.push(to);
        offered.push(message.action as TableAction);
        const answer = claims(to);
        if (answer === "gone") return false;
        const claimed = answer === "claims";
        const tell = () => reply(HAND_OFF_ANSWER, { kind: HAND_OFF_ANSWER, ask: message.ask, claimed });
        if (answer !== "silent") void (typeof claimAfter === "number" ? setTimeout(tell, claimAfter) : claimAfter.then(tell));
        return true;
      },
      send: async (to, message) => {
        if (message.kind === TABLE_ANSWER) forwards.get(message.ask)?.(message.outcome);
        if (message.kind !== TABLE_ASK) return;
        asks.push({ to, action: message.action as TableAction });
        reply(TABLE_ANSWER, { kind: TABLE_ANSWER, ask: message.ask, outcome: { ok: true } });
      },
      ...peers,
    },
  });
  harness.cluster.online.add("ana");
  harness.cluster.online.add("besi");
  assert.deepEqual(await applyOrForward(harness.rt, { kind: "resume", roomId: room, userId: "ana" }), { ok: true });
  assert.ok(activeGames.has(room) && ownsRoom(room), "the table never came to this instance");
  return { ...harness, offers, offered, asks, forward };
}

const settled = async () => {
  await turns(10);
};

describe("a table handed off at shutdown", () => {
  test("goes to the first live peer whose inbox is still kept, and its intents follow it there", async (t) => {
    const { unlocked } = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, offers, offered, asks, sent } = await owningWith(["gone-peer", "live-peer"], (peer) => (peer === "gone-peer" ? "gone" : "claims"));

    await rt.handOffTables(2_000);
    assert.equal(offers.at(-1), "live-peer");
    assert.deepEqual({ ...offered.at(-1), id: "" }, { kind: "resume", roomId: room, userId: "ana", id: "" });
    assert.equal(activeGames.has(room), false, "the table stayed in memory here");
    assert.equal(ownsRoom(room), false);
    assert.deepEqual(unlocked, [ownershipKey(room)]);

    assert.deepEqual(await applyOrForward(rt, { kind: "reaction", roomId: room, userId: "ana", emoji: "👍" }), { ok: true });
    assert.deepEqual(asks.map((a) => [a.to, a.action.kind]), [["live-peer", "reaction"]]);
    assert.equal(sent.filter((e) => e.event === "game:reaction").length, 0, "the reaction was applied here too");
  });

  for (const [does, answer] of [["answers that it did not claim it", "refuses"], ["never answers", "silent"]] as const) {
    test(`goes to the next peer when the first ${does}`, async (t) => {
      scriptLock(t);
      useMemoryTableStores(t, { rows: [[room, duelRow()]] });
      let passed = false;
      const { rt, offers, asks } = await owningWith(["one-peer", "other-peer"], () => {
        if (passed) return "claims";
        passed = true;
        return answer;
      });

      await rt.handOffTables(3_000);
      assert.equal(offers.length, 2);
      assert.deepEqual(await applyOrForward(rt, { kind: "rejoin", roomId: room, userId: "besi" }), { ok: true });
      assert.deepEqual(asks.map((a) => a.to), [offers[1]]);
    });
  }

  test("holds an intent sent while the peer claims, and has the peer answer it", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, asks, offers } = await owningWith(["live-peer"], () => "claims", 100);

    const handing = rt.handOffTables(2_000);
    await eventually(() => offers.length === 1, "the table to be offered");
    const seatLost = applyOrForward(rt, { kind: "seatLost", roomId: room, userId: "besi" });
    assert.deepEqual(await seatLost, { ok: true });
    await handing;
    assert.deepEqual(asks.map((a) => [a.to, a.action.kind]), [["live-peer", "seatLost"]]);
  });

  test("answers a player on another instance through the peer that claimed it, during the hand-off and after", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, asks, offers, forward, sent } = await owningWith(["live-peer"], () => "claims", 100);
    const reaction = (id: string): TableAction => ({ kind: "reaction", roomId: room, userId: "besi", emoji: "👍", id });

    const handing = rt.handOffTables(2_000);
    await eventually(() => offers.length === 1, "the table to be offered");
    assert.deepEqual(await forward(reaction("during")), { ok: true });
    await handing;
    assert.deepEqual(await forward(reaction("after")), { ok: true });
    assert.deepEqual(asks.map((a) => [a.to, a.action.id]), [["live-peer", "during"], ["live-peer", "after"]]);
    assert.equal(sent.filter((e) => e.event === "game:reaction").length, 0, "a reaction was applied here too");
  });

  for (const [when, roundOver] of [["mid-hand", false], ["between hands", true]] as const) {
    test(`${when}, has no turn played and no seat emptied by a clock left running here`, async (t) => {
      const clock = fakeClock();
      t.after(installClock(clock));
      const lock = scriptLock(t);
      const stores = useMemoryTableStores(t, {
        rooms: [[room, { code: "AAAAAA", gameMode: "free_for_all", maxPlayers: 2, status: "in_progress", hostUserId: "ana" }]],
        seats: [[room, ["ana", "besi"].map((userId, seatIndex) => ({ userId, seatIndex, user: { id: userId } as never }))]],
        rows: [[room, duelRow({ players: dealt(), roundOver })]],
      });
      const { rt, offers, sent, cluster } = await owningWith(["live-peer"], () => "claims");
      cluster.online.delete("besi");
      assert.deepEqual(await applyOrForward(rt, { kind: "seatLost", roomId: room, userId: "besi" }), { ok: true });
      const told = sent.length;
      const stored = structuredClone(stores.rows.get(room));
      lock.unlocking = async () => {
        clock.advance(120_000);
        await settled();
      };

      await rt.handOffTables(600_000);
      clock.advance(120_000);
      await settled();
      assert.deepEqual(offers, ["live-peer"]);
      assert.deepEqual(sent.slice(told).map((e) => e.event), []);
      assert.deepEqual(stores.seats.get(room)?.map((s) => s.userId), ["ana", "besi"]);
      assert.deepEqual(stores.rows.get(room), stored);
    });
  }

  test("answers TABLE_UNREACHABLE, never NO_LIVE_GAME, when no peer claims within the budget", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, offers } = await owningWith(["slow-peer"], () => "silent");

    await rt.handOffTables(300);
    assert.deepEqual(offers, ["slow-peer"]);
    assert.equal(ownsRoom(room), true, "the lock was left free with nobody behind it");
    assert.equal(activeGames.has(room), false);
    assert.deepEqual(await applyOrForward(rt, { kind: "seatLost", roomId: room, userId: "besi" }), { ok: false, code: "TABLE_UNREACHABLE" });
    assert.deepEqual(await applyOrForward(rt, { kind: "rejoin", roomId: room, userId: "besi" }), { ok: false, code: "TABLE_UNREACHABLE" });
  });

  test("passes at once over a peer that is gone or cannot be reached, leaving the budget to the next", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    t.mock.method(Math, "random", () => 0.999);
    const { rt, offers, asks } = await owningWith(["gone-peer", "unreachable-peer", "live-peer"], (peer) => {
      if (peer === "unreachable-peer") throw new Error("Redis timeout");
      return peer === "gone-peer" ? "gone" : "claims";
    });

    await rt.handOffTables(900);
    assert.deepEqual(offers, ["gone-peer", "unreachable-peer", "live-peer"]);
    assert.deepEqual(await applyOrForward(rt, { kind: "rejoin", roomId: room, userId: "besi" }), { ok: true });
    assert.deepEqual(asks.map((a) => a.to), ["live-peer"]);
  });

  test("is offered to each peer once, in an order drawn per table, so one peer is not sent them all", async (t) => {
    scriptLock(t);
    const tables = [room, `table-hand-off-room-${++rooms}`];
    useMemoryTableStores(t, { rows: tables.map((id) => [id, duelRow()]) });
    const peers = ["peer-a", "peer-b", "peer-c"];
    const orders: string[][] = [];
    for (const [i, drawn] of [0, 0.999].entries()) {
      room = tables[i]!;
      const { rt, offers } = await owningWith(peers, () => "gone");
      const random = t.mock.method(Math, "random", () => drawn);
      await rt.handOffTables(2_000);
      random.mock.restore();
      assert.deepEqual([...offers].sort(), peers);
      orders.push(offers);
    }
    assert.notEqual(orders[0]![0], orders[1]![0]);
  });

  test("is offered to nobody more once the budget is spent, and an answer that comes after it changes nothing", async (t) => {
    const clock = fakeClock();
    t.after(installClock(clock));
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const late = Promise.withResolvers<void>();
    const { rt, offers } = await owningWith(
      ["late-peer", "other-late-peer"],
      () => {
        clock.advance(2_000);
        return "claims";
      },
      late.promise
    );

    await rt.handOffTables(2_000);
    assert.equal(offers.length, 1);
    late.resolve();
    await settled();
    assert.equal(ownsRoom(room), true);
    assert.deepEqual(await applyOrForward(rt, { kind: "rejoin", roomId: room, userId: "besi" }), { ok: false, code: "TABLE_UNREACHABLE" });
  });

  test("is kept, as before, when no peer is alive", async (t) => {
    const { unlocked } = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, offers, sent } = await owningWith([], () => "claims");

    await rt.handOffTables(2_000);
    assert.deepEqual(offers, []);
    assert.equal(activeGames.has(room) && ownsRoom(room), true, "a table with nobody to take it was given up");
    assert.deepEqual(unlocked, []);
    assert.deepEqual(await applyOrForward(rt, { kind: "reaction", roomId: room, userId: "ana", emoji: "👍" }), { ok: true });
    assert.equal(sent.filter((e) => e.event === "game:reaction").length, 1);
  });

  test("is held to the end when the store drops between reading the peers and offering", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt } = await owningWith(["live-peer"], () => "claims");
    rt.peers.offer = async () => {
      throw new Error("Redis unreachable");
    };

    await rt.handOffTables(2_000);
    assert.equal(ownsRoom(room), true, "the lock was left free with nobody behind it");
    assert.deepEqual(await applyOrForward(rt, { kind: "seatLost", roomId: room, userId: "besi" }), { ok: false, code: "TABLE_UNREACHABLE" });
  });

  test("that throws half-way costs the shutdown nothing, and reads as unreachable, never as no game", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt } = await owningWith(["live-peer"], () => "claims");
    rt.peers.offer = () => {
      throw new Error("not a promise");
    };

    await rt.handOffTables(2_000);
    assert.deepEqual(await applyOrForward(rt, { kind: "seatLost", roomId: room, userId: "besi" }), { ok: false, code: "TABLE_UNREACHABLE" });
  });

  test("is kept, and its lock taken back, when the ownership connection is down", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, offers, cluster } = await owningWith(["live-peer"], () => "claims");
    lock.down = true;
    lock.sessions.at(-1)!.emit("error", new Error("Connection terminated unexpectedly"));
    const askedBefore = lock.asked;

    await rt.handOffTables(2_000);
    assert.deepEqual(offers, [], "a table whose lock this instance could not release was offered");
    assert.deepEqual(lock.unlocked, []);
    assert.equal(activeGames.has(room) && ownsRoom(room), true, "the table was given up with its lock unreleased");

    lock.down = false;
    await eventually(() => lock.asked > askedBefore, "the reclaim to take the lock back", 5_000);
    assert.equal(ownsRoom(room), true);
    cluster.online.delete("besi");
    assert.deepEqual(await applyOrForward(rt, { kind: "seatLost", roomId: room, userId: "besi" }), { ok: true });
    assert.equal(pending("disconnect", seatKey(room, "besi")), true, "the seat lost did not get the in-game grace");
    assert.deepEqual(usersInLobbyGrace(room), [], "a seat at a live table was held as a lobby seat");
  });

  test("follows a peer whose claim landed but whose answer was lost", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    let claimed = false;
    const { rt, asks } = await owningWith(
      ["deaf-peer"],
      () => {
        lock.elsewhere.add(ownershipKey(room));
        claimed = true;
        return "silent";
      },
      0,
      { ownerOf: async () => (claimed ? "deaf-peer" : null), up: async () => true }
    );

    await rt.handOffTables(1_500);
    assert.equal(ownsRoom(room), false, "this instance took back a lock the peer holds");
    assert.deepEqual(await applyOrForward(rt, { kind: "rejoin", roomId: room, userId: "besi" }), { ok: true });
    assert.deepEqual(asks.map((a) => [a.to, a.action.kind]), [["deaf-peer", "rejoin"]]);
  });

  test("is offered only once the intent being applied and every write it queues have landed", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, offers } = await owningWith(["live-peer"], () => "claims");
    const step = () => Promise.withResolvers<void>();
    const [applied, written, writtenLate] = [step(), step(), step()];
    t.mock.method(roomStore, "upsertRoomPlayer", async () => {
      await applied.promise;
      void queueBarrier(room, () => written.promise);
    });
    const rejoined = applyOrForward(rt, { kind: "rejoin", roomId: room, userId: "ana" });

    const handing = rt.handOffTables(5_000);
    await settled();
    assert.deepEqual(offers, [], "offered while an intent was being applied");
    applied.resolve();
    await settled();
    assert.deepEqual(offers, [], "offered before what it changed was written");
    void queueBarrier(room, () => writtenLate.promise);
    written.resolve();
    await settled();
    assert.deepEqual(offers, [], "offered before a write queued during the wait");
    writtenLate.resolve();
    await handing;
    assert.deepEqual(await rejoined, { ok: true });
    assert.deepEqual(offers, ["live-peer"]);
  });

  test("is offered only once every intent being applied has ended, not the first of them", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, offers } = await owningWith(["live-peer"], () => "claims");
    const slow = Promise.withResolvers<void>();
    t.mock.method(roomStore, "upsertRoomPlayer", async (_roomId: string, userId: string) => {
      if (userId === "ana") await slow.promise;
    });
    const rejoining = applyOrForward(rt, { kind: "rejoin", roomId: room, userId: "ana" });
    assert.deepEqual(await applyOrForward(rt, { kind: "rejoin", roomId: room, userId: "besi" }), { ok: true });
    await settled();

    const handing = rt.handOffTables(5_000);
    await settled();
    assert.deepEqual(offers, [], "offered while an intent was being applied");
    slow.resolve();
    await handing;
    assert.deepEqual(await rejoining, { ok: true });
    assert.deepEqual(offers, ["live-peer"]);
  });

  test("is offered to nobody when it closes while its last write lands", async (t) => {
    const { unlocked } = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, offers } = await owningWith(["live-peer"], () => "claims");
    const last = Promise.withResolvers<void>();
    void queueBarrier(room, () => last.promise);

    const handing = rt.handOffTables(2_000);
    await settled();
    activeGames.delete(room);
    last.resolve();
    await handing;
    assert.deepEqual([offers, unlocked], [[], []]);
  });

  test("is kept when its last write does not land within the budget", async (t) => {
    const { unlocked } = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, offers } = await owningWith(["live-peer"], () => "claims");
    const stuck = Promise.withResolvers<void>();
    void queueBarrier(room, () => stuck.promise);

    await rt.handOffTables(100);
    stuck.resolve();
    assert.deepEqual(offers, []);
    assert.deepEqual(unlocked, []);
    assert.equal(activeGames.has(room) && ownsRoom(room), true);
    assert.deepEqual(await applyOrForward(rt, { kind: "reaction", roomId: room, userId: "ana", emoji: "👍" }), { ok: true });
  });

  test("and kept after all, applies here what its own players and another instance sent meanwhile", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt, asks, forward, sent } = await owningWith(["live-peer"], () => "claims");
    const reactions = () => sent.filter((e) => e.event === "game:reaction").length;
    const stuck = Promise.withResolvers<void>();
    void queueBarrier(room, () => stuck.promise);

    const handing = rt.handOffTables(100);
    await settled();
    const forwarded = forward({ kind: "reaction", roomId: room, userId: "besi", emoji: "👍", id: "meanwhile" });
    const own = applyOrForward(rt, { kind: "reaction", roomId: room, userId: "ana", emoji: "👍" });
    await settled();
    assert.equal(reactions(), 0, "applied while the table might still leave");
    await handing;
    stuck.resolve();
    assert.deepEqual([await forwarded, await own], [{ ok: true }, { ok: true }]);
    assert.equal(reactions(), 2);
    assert.deepEqual(asks, []);
  });

  test("is kept when the live peers cannot be read", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const { rt } = await owningWith([], () => "claims");
    rt.peers.live = async () => {
      throw new Error("Redis unreachable");
    };

    await rt.handOffTables(2_000);
    assert.equal(activeGames.has(room) && ownsRoom(room), true);
  });
});

describe("a peer taken a table at its owner's shutdown", () => {
  /** What this instance answers a departing owner that offers it `room`, after offers with a field of theirs `broken`. */
  async function claimOffered(broken: Record<string, unknown>[] = []): Promise<unknown> {
    const handlers = new Map<string, InstanceHandler>();
    const answered = Promise.withResolvers<unknown>();
    recordingRuntime({
      peers: {
        on: (kind, handler) => void handlers.set(kind, handler),
        send: async (_to, message) => answered.resolve("claimed" in message ? message.claimed : undefined),
      },
    });
    const action = { kind: "resume", roomId: room, userId: "ana", id: "resume-1" };
    const offered = { kind: HAND_OFF, from: "departing-owner", ask: "hand-off", action };
    for (const fields of broken) {
      void handlers.get(HAND_OFF)?.({ ...offered, ...fields });
      await settled();
      assert.equal(ownsRoom(room), false, `took a table offered with ${JSON.stringify(Object.keys(fields))} broken`);
    }
    void handlers.get(HAND_OFF)?.(offered);
    return answered.promise;
  }

  test("refuses it on its way out itself, taking no lock", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    t.after(__resetShutdown);
    beginShutdown();
    assert.equal(await claimOffered(), false);
    assert.equal(lock.asked, 0);
  });

  test("refuses one whose lock another instance got to first", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    lock.elsewhere.add(ownershipKey(room));
    assert.equal(await claimOffered(), false);
    assert.equal(activeGames.has(room), false);
  });

  test("refuses one with nothing stored to restore, and hands its lock back", async (t) => {
    const { unlocked } = scriptLock(t);
    useMemoryTableStores(t);
    assert.equal(await claimOffered(), false);
    assert.equal(ownsRoom(room), false);
    assert.deepEqual(unlocked, [ownershipKey(room)]);
  });

  test("takes none whose owner it could not tell, and still takes a sound offer after", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    assert.equal(await claimOffered([{ from: undefined }, { ask: 7 }]), true);
    assert.equal(lock.asked, 1);
    assert.equal(activeGames.has(room), true);
  });

  /** This instance with a departing owner: `offer` has it offer `room` and resolves on the answer; other messages go to `onSend`. */
  function withDeparting(onSend: (message: InstanceMessage) => void = () => {}, peers: Partial<Peers> = {}) {
    const handlers = new Map<string, InstanceHandler>();
    const deliver = (message: InstanceMessage) => void handlers.get(message.kind)?.(message);
    const answered = new Map<unknown, (claimed: unknown) => void>();
    const harness = recordingRuntime({
      peers: {
        on: (kind, handler) => void handlers.set(kind, handler),
        send: async (_to, message) => (message.kind === HAND_OFF_ANSWER ? answered.get(message.ask)?.(message.claimed) : onSend(message)),
        ...peers,
      },
    });
    for (const userId of ["ana", "besi"]) harness.cluster.online.add(userId);
    const offer = () =>
      new Promise<unknown>((resolve) => {
        const ask = `${room}-hand-off-${answered.size}`;
        answered.set(ask, resolve);
        deliver({ kind: HAND_OFF, from: "departing-owner", ask, action: { kind: "resume", roomId: room, userId: "ana", id: ask } });
      });
    return { ...harness, offer, deliver };
  }

  test("waits for a takeover of it already running here, as an intent forwarded here does, and restores it once", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const answers: unknown[] = [];
    const { rt, offer, deliver } = withDeparting((message) => void (message.kind === TABLE_ANSWER && answers.push(message.outcome)));
    const claim = activeGameStore.claim;
    const read = Promise.withResolvers<void>();
    const entered = t.mock.method(activeGameStore, "claim", async (roomId: string) => (await read.promise, claim(roomId)));
    const takeovers = await scraped("table_takeovers_total");

    const resumed = applyOrForward(rt, { kind: "resume", roomId: room, userId: "ana" });
    await eventually(() => entered.mock.callCount() === 1, "the takeover to read the row");
    const claimed = offer();
    deliver({ kind: TABLE_ASK, from: "asker-instance", ask: "early", action: { kind: "reaction", roomId: room, userId: "besi", emoji: "👍", id: "early" } });
    await settled();
    read.resolve();
    assert.deepEqual([await resumed, await claimed], [{ ok: true }, true]);
    await settled();
    assert.deepEqual(answers, [{ ok: true }]);
    assert.equal((await scraped("table_takeovers_total")) - takeovers, 1);
    assert.equal(lock.asked, 1);
  });

  test("takes it with its turn clock running, and again once given back, once however often it is offered at once", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow({ players: dealt() })]] });
    const { offer } = withDeparting();
    const giveBack = async () => {
      clearRoomTimers(room);
      activeGames.delete(room);
      await releaseRoom(room);
    };
    assert.equal(await offer(), true);
    assert.notEqual(activeGames.get(room)?.turnDeadlineMs, undefined, "no clock runs at the table taken");
    await giveBack();
    assert.deepEqual(await Promise.all([offer(), offer()]), [true, true]);
    assert.equal(lock.asked, 2);
  });

  test("applies to it an intent whose own ask came to nothing meanwhile, restoring nothing over it", async (t) => {
    scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const asks: InstanceMessage[] = [];
    const { rt, offer, deliver } = withDeparting((message) => void asks.push(message), { ownerOf: async () => "departing-owner", up: async () => true });
    const rejoined = applyOrForward(rt, { kind: "rejoin", roomId: room, userId: "besi" });
    await eventually(() => asks.length === 1, "the intent to reach the departing owner");
    assert.equal(await offer(), true);
    const taken = activeGames.get(room);

    deliver({ kind: TABLE_ANSWER, ask: asks[0]!.ask, outcome: { ok: false, code: "NOT_THIS_INSTANCE" } });
    assert.deepEqual(await rejoined, { ok: true });
    assert.equal(activeGames.get(room), taken);
  });

  test("takes it with one lock while its own sweep settles the round the table is owed", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, { ...duelRow(), pendingResults: [pendingEntry([], "free_for_all", new Date())] }]] });
    const claimed = claimOffered();
    await resumeOrphanedTables(recordingRuntime().rt);
    assert.equal(await claimed, true);
    assert.equal(activeGames.has(room) && ownsRoom(room), true);
    assert.deepEqual([lock.asked, lock.unlocked], [1, []], "a lock taken twice is never freed by the one unlock its release sends");
  });

  test("refuses one whose restore fails, and hands its lock back for the next peer", async (t) => {
    const { unlocked } = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    t.mock.method(activeGameStore, "claim", async () => {
      throw new Error("Query read timeout");
    });
    assert.equal(await claimOffered(), false);
    assert.equal(ownsRoom(room), false, "a table nobody plays was kept from every other peer");
    assert.deepEqual(unlocked, [ownershipKey(room)]);
  });

  test("takes it while an intent of its own waits on that owner, and the owner's forward of it is answered", async (t) => {
    const lock = scriptLock(t);
    useMemoryTableStores(t, { rows: [[room, duelRow()]] });
    const handlers = new Map<string, InstanceHandler>();
    const deliver = (message: InstanceMessage) => void handlers.get(message.kind)?.(message);
    const OWNER = "departing-owner";
    let held: InstanceMessage | null = null;
    const claimed: unknown[] = [];
    const harness = recordingRuntime({
      peers: {
        on: (kind, handler) => void handlers.set(kind, handler),
        ownerOf: async () => OWNER,
        up: async () => true,
        // The departing owner: it holds this peer's ask until the claim is answered, then forwards
        // the ask back here, the table's new owner, and relays the answer.
        send: async (to, message) => {
          assert.equal(to, OWNER);
          if (message.kind === TABLE_ASK && message.from === harness.rt.peers.self && !held) {
            held = message;
            return;
          }
          if (message.kind === HAND_OFF_ANSWER) {
            claimed.push(message.claimed);
            const ask = held!;
            setImmediate(() => deliver({ ...ask, from: OWNER, ask: "forwarded" }));
            return;
          }
          if (message.kind === TABLE_ANSWER && message.ask === "forwarded") {
            setImmediate(() => deliver({ kind: TABLE_ANSWER, ask: held!.ask, outcome: message.outcome }));
          }
        },
      },
    });
    harness.cluster.online.add("ana");

    const rejoin = applyOrForward(harness.rt, { kind: "rejoin", roomId: room, userId: "ana" });
    await eventually(() => held, "the peer's own ask to reach the departing owner");
    deliver({ kind: HAND_OFF, from: OWNER, ask: "hand-off", action: { kind: "resume", roomId: room, userId: "ana", id: "resume-1" } });

    assert.deepEqual(await rejoin, { ok: true });
    assert.deepEqual(claimed, [true], "the hand-off was not claimed");
    // A claim that waited for the attempt would wait out the attempt's ask, past the second a
    // departing owner gives each peer (`tableHandOff.ts`), and the attempt would then read the lock.
    assert.equal(lock.reads, 0, "the claim waited for an ask only the claim could answer");
    assert.equal(activeGames.has(room) && ownsRoom(room), true);
  });
});
