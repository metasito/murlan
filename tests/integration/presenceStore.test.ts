// tests/integration/presenceStore.test.ts — where each account is connected, on the real Redis:
// a late clear never erases a replacement, a dead instance's accounts are cleared and reported
// exactly once however many instances sweep it, and an instance whose liveness lapsed puts back
// what a sweep took from it.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { eventually } from "../helpers/client.ts";
import { hasDatabase, skipMessage } from "../helpers/testServer.ts";
import { HEAL_CHUNK, INVITE_PUSHES_MAX, LEAVING_MS, SOCIAL_TTL_MS, openPresenceStore, type PresenceStore } from "../../server/store/presence.ts";
import { DRAINING_SPREAD_MS } from "../../lib/reconnectDelay.ts";
import { closeRedis, redisReady } from "../../server/store/redis.ts";
import { startProxy, targetOf, viaProxy, type Proxy } from "../helpers/tcpProxy.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { storePresence } from "../../server/socket/socketOutbox.ts";
import { sweepFinishedTables } from "../../server/game/gamePersistence.ts";
import { resumeOrphanedTables } from "../../server/game/tableLifecycle.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { activeGameStore } from "../../server/store/activeGameStore.ts";
import { startRound } from "../../lib/game/gameEngine.ts";
import { settleInFlight } from "../../server/shared/inFlight.ts";
import { scraped } from "../helpers/scrape.ts";

describe("the presence store", { skip: hasDatabase() ? false : skipMessage() }, () => {
  const redisUrl = process.env.REDIS_URL!;
  const probe = createClient({ url: redisUrl });
  probe.on("error", () => {});
  const opened: PresenceStore[] = [];
  const namespaces: string[] = [];

  /** Instances on one keyspace of their own, with no heartbeat of their own: each test beats them. */
  function cluster() {
    const ns = `murlan#presence_${randomUUID().slice(0, 8)}`;
    namespaces.push(ns);
    return {
      ns,
      open(id = randomUUID()) {
        const store = openPresenceStore({ id, ns, heartbeat: false });
        opened.push(store);
        return store;
      },
      key: (name: string) => `${ns}:${name}`,
    };
  }

  /** Every connection opened so far is up. One a test left behind its closed proxy never is, and would hold each later test the whole timeout. */
  const linked = async () => assert.ok(await redisReady(), "a connection is not up: an earlier test left a store open behind a proxy it closed");

  /** The stores before the proxy: one still open would look for it for ever. */
  const closeWithStores = (proxy: Proxy) => {
    for (const store of opened) store.close();
    return proxy.close();
  };

  before(() => probe.connect());
  after(async () => {
    for (const store of opened) store.close();
    for (const ns of namespaces) {
      const keys: string[] = [];
      for await (const batch of probe.scanIterator({ MATCH: `${ns}:*`, COUNT: 500 })) keys.push(...batch);
      if (keys.length) await probe.del(keys);
    }
    probe.destroy();
    closeRedis();
  });

  test("invites to one friend push once a room and only so often over all rooms, whichever instance asks", async () => {
    const c = cluster();
    const [x, y] = [c.open(), c.open()];
    await linked();
    assert.equal(await x.claimInvitePush("ana", "room-0"), true);
    assert.equal(await y.claimInvitePush("ana", "room-0"), false, "a second push for the same room");
    const more = [];
    for (let i = 1; i <= INVITE_PUSHES_MAX; i++) more.push(await (i % 2 ? x : y).claimInvitePush("ana", `room-${i}`));
    assert.deepEqual(more, [...Array(INVITE_PUSHES_MAX - 1).fill(true), false]);
    assert.ok((await probe.pTTL(c.key("invite-pushes:ana"))) > 0, "the count never ends");
    assert.equal(await x.claimInvitePush("bea", "room-9"), true, "another friend is held back too");
  });

  test("an evicted socket's late clear leaves its replacement's entry and seat", async () => {
    const c = cluster();
    const [x, y] = [c.open(), c.open()];
    await linked();
    await Promise.all([x.beat(), y.beat()]);
    x.record("ana", "sock-a");
    x.seat("sock-a", "room-1");
    // Each connect is its own write, so the replacement's must be the later one.
    await eventually(async () => (await x.locate(["ana"])).get("ana")?.socket === "sock-a", "the first connection's entry");
    y.record("ana", "sock-b");
    y.seat("sock-b", "room-1");
    await eventually(async () => (await x.locate(["ana"])).get("ana")?.socket === "sock-b", "the replacement's entry");

    x.forget("ana", "sock-a");
    x.unseat("sock-a");
    // Clears run one at a time, so once a later one has landed the late one has too.
    x.record("zed", "sock-z");
    await eventually(async () => (await probe.exists(c.key("online:zed"))) === 1, "the barrier's entry");
    x.forget("zed", "sock-z");
    await eventually(async () => (await probe.exists(c.key("online:zed"))) === 0, "the late clear to land");
    assert.equal(await probe.exists(c.key("table:sock-a")), 0);

    const where = (await y.locate(["ana"], { tables: true })).get("ana");
    assert.deepEqual(where, { instance: y.id, socket: "sock-b", table: "room-1" });
    assert.equal((await probe.hGet(c.key(`instance-sockets:${y.id}`), "ana"))?.split("|")[0], "sock-b");
  });

  test("a clear by the socket the entry names removes it, and its instance stops listing the account", async () => {
    const c = cluster();
    const x = c.open();
    await linked();
    await x.beat();
    x.record("ben", "sock-1");
    await eventually(async () => (await x.locate(["ben"])).has("ben"), "the entry");
    x.forget("ben", "sock-1");
    await eventually(async () => (await probe.exists(c.key("online:ben"))) === 0, "the entry to clear");
    await eventually(async () => (await probe.hExists(c.key(`instance-sockets:${x.id}`), "ben")) === 0, "the listing to clear");
  });

  test("an entry whose instance has no liveness reads as offline", async () => {
    const c = cluster();
    const [x, y] = [c.open(), c.open()];
    await linked();
    await Promise.all([x.beat(), y.beat()]);
    y.record("cara", "sock-c");
    await eventually(async () => (await x.locate(["cara"])).has("cara"), "the entry");
    await probe.del(c.key(`instance:${y.id}`));
    assert.equal((await x.locate(["cara"])).has("cara"), false);
    assert.equal(await x.livePeers(), 0);
  });

  test("an account on an instance already known alive is located in one read, and one whose instance died or came back is still answered right", async () => {
    const c = cluster();
    let reads = 0;
    const link = await startProxy(targetOf(redisUrl, 6379), {
      onClientBytes: (chunk) => { reads += chunk.toString().split("MGET").length - 1; },
    });
    const x = openPresenceStore({ ns: c.ns, url: viaProxy(redisUrl, link), heartbeat: false });
    opened.push(x);
    const [y, z] = [c.open(), c.open()];
    try {
      await linked();
      await Promise.all([x.beat(), y.beat(), z.beat()]);
      y.record("yan", "sock-y");
      z.record("zoe", "sock-z");
      await eventually(async () => (await probe.exists([c.key("online:yan"), c.key("online:zoe")])) === 2, "both entries");
      const located = async (...ids: string[]) => {
        reads = 0;
        return [[...(await x.locate(ids)).keys()], reads];
      };
      assert.deepEqual(await located("yan"), [["yan"], 2]);
      assert.deepEqual(await located("yan"), [["yan"], 1]);
      assert.deepEqual(await located("yan", "zoe"), [["yan", "zoe"], 2]);
      await probe.del(c.key(`instance:${y.id}`));
      assert.deepEqual(await located("yan", "zoe"), [["zoe"], 1]);
      await y.beat();
      assert.deepEqual(await located("yan", "zoe"), [["yan", "zoe"], 2]);
      assert.deepEqual(await x.shownOnline(["yan", "zoe"]), new Set(["yan", "zoe"]));
    } finally {
      await closeWithStores(link);
    }
  });

  test("two live instances sweep one dead one at once, and each of its accounts is reported exactly once", async () => {
    const c = cluster();
    const [a, b, dead] = [c.open(), c.open(), c.open()];
    await linked();
    await Promise.all([a.beat(), b.beat(), dead.beat()]);
    const users = Array.from({ length: 20 }, (_, i) => `u${i}`);
    for (const u of users) {
      dead.record(u, `s-${u}`);
      dead.seat(`s-${u}`, "room-d");
    }
    dead.record("standing", "s-standing");
    a.record("alive", "s-alive");
    await eventually(async () => (await a.locate([...users, "standing"])).size === users.length + 1, "the dead instance's entries");
    await eventually(async () => (await probe.exists(users.map((u) => c.key(`table:s-${u}`)))) === users.length, "the dead instance's seats");

    const reported: string[] = [];
    const leftAts = new Set<Date | null>();
    const seats: [string, string][] = [];
    for (const x of [a, b]) x.onLost((ids, leftAt, _, sat) => (reported.push(...ids), leftAts.add(leftAt), seats.push(...sat)));
    dead.close();
    await probe.del(c.key(`instance:${dead.id}`));
    await Promise.all([a.beat(), b.beat(), a.beat(), b.beat()]);

    assert.deepEqual([...reported].sort(), [...users, "standing"].sort(), "an account was reported twice, or not at all");
    assert.deepEqual(
      seats.sort(),
      users.map((u) => [u, "room-d"]).sort(),
      "a seat was reported twice, not at all, or for an account that sat nowhere"
    );
    assert.deepEqual([...leftAts], [null], "a crashed instance was said to have left at a time");
    assert.equal((await a.locate(users)).size, 0);
    assert.equal(await probe.exists(users.map((u) => c.key(`online:${u}`))), 0);
    assert.equal(await probe.exists(users.map((u) => c.key(`table:s-${u}`))), 0);
    assert.equal(await probe.exists(c.key(`instance-sockets:${dead.id}`)), 0);
    assert.equal(await probe.sIsMember(c.key("instances"), dead.id), 0);
    assert.equal((await a.locate(["alive"])).has("alive"), true, "a live instance's account was swept");
  });

  test("a dead instance that held no accounts is reported gone exactly once however many instances sweep it, and a live one never", async () => {
    const c = cluster();
    const [a, b, dead] = [c.open(), c.open(), c.open()];
    await linked();
    await Promise.all([a.beat(), b.beat(), dead.beat()]);
    const gone: string[] = [];
    for (const x of [a, b]) x.onGone((instance) => gone.push(instance));
    await Promise.all([a.beat(), b.beat()]);
    assert.deepEqual(gone, [], "a live instance was reported gone");

    dead.close();
    await probe.del(c.key(`instance:${dead.id}`));
    await Promise.all([a.beat(), b.beat(), a.beat(), b.beat()]);
    await Promise.all([a.beat(), b.beat()]);

    assert.deepEqual(gone, [dead.id]);
    assert.equal(await probe.sIsMember(c.key("instances"), dead.id), 0);
  });

  test("an instance stopping sweeps no peer, so a dead one is reported by an instance that stays", async () => {
    const c = cluster();
    const [stopping, stays, dead] = [c.open(), c.open(), c.open()];
    await linked();
    await Promise.all([stopping.beat(), stays.beat(), dead.beat()]);
    const gone: string[] = [];
    stopping.onGone((instance) => gone.push(`stopping:${instance}`));
    stays.onGone((instance) => gone.push(`stays:${instance}`));
    stopping.quiesce();

    dead.close();
    await probe.del(c.key(`instance:${dead.id}`));
    await stopping.beat();
    assert.deepEqual(gone, [], "an instance on its way out swept a peer");
    assert.equal(await probe.sIsMember(c.key("instances"), dead.id), 1);
    await stays.beat();
    assert.deepEqual(gone, [`stays:${dead.id}`]);
  });

  test("an instance that starts stopping while it removes a dead one leaves that one to report for an instance that stays", async () => {
    const c = cluster();
    const [stays, dead] = [c.open(), c.open()];
    const stopping = openPresenceStore({
      ns: c.ns,
      heartbeat: false,
      // The removal's own guard is the one on the dead instance's liveness alone: SIGTERM lands between its read and its EXEC.
      hooks: { beforeExec: async (keys) => void (keys.length === 1 && keys[0] === c.key(`instance:${dead.id}`) && stopping.quiesce()) },
    });
    opened.push(stopping);
    await linked();
    await Promise.all([stopping.beat(), stays.beat(), dead.beat()]);
    const gone: string[] = [];
    stopping.onGone((instance) => gone.push(`stopping:${instance}`));
    stays.onGone((instance) => gone.push(`stays:${instance}`));

    dead.close();
    await probe.del(c.key(`instance:${dead.id}`));
    await stopping.beat();
    assert.deepEqual(gone, [], "an instance on its way out reported a peer gone, and its wake was lost");
    assert.equal(await probe.sIsMember(c.key("instances"), dead.id), 1, "the dead instance was left for nobody to report");
    await stays.beat();
    assert.deepEqual(gone, [`stays:${dead.id}`]);
    assert.equal(await probe.sIsMember(c.key("instances"), dead.id), 0);
  });

  test("a leaving instance's departures are reported by a peer's sweep once the reconnect window has passed, and one that came back elsewhere never", async () => {
    const c = cluster();
    const [peer, leaving] = [c.open(), c.open()];
    await linked();
    await Promise.all([peer.beat(), leaving.beat()]);
    leaving.record("early", "s-early");
    leaving.record("gone", "s-gone");
    leaving.record("back", "s-back");
    leaving.seat("s-gone", "room-l");
    await eventually(async () => (await peer.locate(["early", "gone", "back"])).size === 3, "the entries");
    await eventually(async () => (await probe.exists(c.key("table:s-gone"))) === 1, "the seat");
    const reported: string[] = [];
    const seats: [string, string][] = [];
    let leftAt: Date | null = null;
    peer.onLost((ids, at, _, sat) => {
      reported.push(...ids);
      seats.push(...sat);
      leftAt = at;
    });

    assert.equal(leaving.forget("early", "s-early"), false, "a departure before leave() is its own instance's to report");
    await eventually(async () => !(await peer.locate(["early"])).has("early"), "the early departure's clear");
    const leaveAt = Date.now();
    await leaving.leave();
    assert.equal(await probe.exists(c.key(`instance:${leaving.id}`)), 0, "leave() resolved before the liveness went");
    assert.equal(leaving.forget("gone", "s-gone"), true, "a departure after leave() was not left to the sweep");
    assert.equal(leaving.forget("back", "s-back"), true);
    await settleInFlight(5_000);
    assert.equal((await peer.locate(["gone"])).has("gone"), false, "a leaving instance's account reads as online, so a seat it held is never released");
    assert.deepEqual(await peer.liveInstances(), [], "a leaving instance reads as a peer to hand work to");
    assert.deepEqual([...(await peer.shownOnline(["gone", "early"]))], ["gone"], "friends were told of a departure inside the reconnect window");
    peer.record("back", "s-back-2");
    await eventually(async () => (await peer.locate(["back"])).get("back")?.instance === peer.id, "the reconnect's entry");
    assert.deepEqual([...(await peer.shownOnline(["back"]))], ["back"]);
    await peer.beat();
    assert.deepEqual(reported, [], "a departure was reported inside the reconnect window");

    const window = await probe.pTTL(c.key(`instance-leaving:${leaving.id}`));
    assert.ok(window > DRAINING_SPREAD_MS && window <= LEAVING_MS, `the window is ${window} ms`);
    await probe.del(c.key(`instance-leaving:${leaving.id}`));
    assert.deepEqual([...(await peer.shownOnline(["gone"]))], ["gone"], "a departure was shown offline before the sweep that tells its friends");
    await peer.beat();
    assert.deepEqual(reported, ["gone"]);
    assert.deepEqual(seats, [], "a seat a left instance's own disconnect already dropped was dropped again");
    assert.equal(await probe.exists(c.key("table:s-gone")), 0, "the swept socket's seat outlived its sweep");
    assert.deepEqual([...(await peer.shownOnline(["gone"]))], [], "a reported departure is still shown online");
    const said = leftAt as Date | null;
    assert.ok(said && Math.abs(said.getTime() - leaveAt) < 2_000, `the sweep said the instance left at ${said?.toISOString()}`);
    assert.equal(await probe.exists(c.key(`instance-left:${leaving.id}`)), 0, "the leaving time outlived the final sweep");
    assert.equal((await peer.locate(["back"])).get("back")?.instance, peer.id, "the reconnect's entry was swept");
  });

  test("a departure after leave() whose connect never reached Redis is cleared at once, not left to a sweep", async () => {
    const c = cluster();
    const [peer, leaving] = [c.open(), c.open()];
    await linked();
    await Promise.all([peer.beat(), leaving.beat()]);
    const reported: string[] = [];
    peer.onLost((ids) => reported.push(...ids));
    leaving.record("fresh", "s-fresh");
    void leaving.leave();
    assert.equal(leaving.forget("fresh", "s-fresh"), false, "a departure no sweep can see was left to one");
    await eventually(async () => (await probe.exists(c.key("online:fresh"))) === 0, "the entry to be cleared");
    await probe.del(c.key(`instance-leaving:${leaving.id}`));
    await peer.beat();
    assert.deepEqual(reported, []);
  });

  test("a clear that failed before leave() is made by leave(), with no beat left to retry it", async () => {
    const c = cluster();
    const proxy = await startProxy(targetOf(redisUrl, 6379));
    try {
      const peer = c.open();
      const x = openPresenceStore({ ns: c.ns, url: viaProxy(redisUrl, proxy), heartbeat: false });
      opened.push(x);
      await linked();
      await Promise.all([peer.beat(), x.beat()]);
      const reported: string[] = [];
      peer.onLost((ids) => reported.push(...ids));
      x.record("uli", "s-uli");
      await eventually(async () => (await peer.locate(["uli"])).has("uli"), "the entry");
      proxy.refuse(true);
      await eventually(() => x.locate(["uli"]).then(() => false, () => true), "reads to fail");
      assert.equal(x.forget("uli", "s-uli"), false);
      await settleInFlight(10_000);
      assert.equal(await probe.exists(c.key("online:uli")), 1, "the clear reached Redis while it was refused");
      proxy.refuse(false);
      await eventually(() => x.locate(["uli"]).then(() => true, () => false), "the link to come back");
      await x.leave();
      await eventually(async () => (await probe.exists(c.key("online:uli"))) === 0, "the failed clear to be retried");
      await eventually(async () => (await probe.exists(c.key(`instance:${x.id}`))) === 0, "the liveness to go");
      await probe.del(c.key(`instance-leaving:${x.id}`));
      await peer.beat();
      assert.deepEqual(reported, [], "an account cleared before leave() was announced again by the sweep");
    } finally {
      await closeWithStores(proxy);
    }
  });

  test("a beat in flight when leave() is called never puts the liveness back", async () => {
    const c = cluster();
    const x = c.open();
    await linked();
    await x.beat();
    const beating = x.beat();
    void x.leave();
    await beating;
    await settleInFlight(10_000);
    assert.equal(await probe.exists(c.key(`instance:${x.id}`)), 0, "a left instance reads as alive");
  });

  test("leave() marks the instance gone without waiting on a clear it retries", async () => {
    const c = cluster();
    const proxy = await startProxy(targetOf(redisUrl, 6379));
    let gate: Promise<void> | null = null;
    let release = () => {};
    try {
      const x = openPresenceStore({ ns: c.ns, url: viaProxy(redisUrl, proxy), heartbeat: false, hooks: { beforeExec: async () => void (await gate) } });
      opened.push(x);
      await linked();
      await x.beat();
      x.record("uli", "s-uli");
      await eventually(async () => (await probe.exists(c.key("online:uli"))) === 1, "the entry");
      proxy.refuse(true);
      await eventually(() => x.locate(["uli"]).then(() => false, () => true), "reads to fail");
      x.forget("uli", "s-uli");
      await settleInFlight(10_000);
      gate = new Promise((resolve) => (release = resolve));
      proxy.refuse(false);
      await eventually(() => x.locate(["uli"]).then(() => true, () => false), "the link to come back");
      void x.leave();
      await eventually(async () => (await probe.exists(c.key(`instance:${x.id}`))) === 0, "the liveness to go while a clear is held");
      assert.equal(await probe.exists(c.key("online:uli")), 1, "the clear was not held");
      release();
      await eventually(async () => (await probe.exists(c.key("online:uli"))) === 0, "the retried clear");
    } finally {
      release();
      await closeWithStores(proxy);
    }
  });

  test("a departure after leave() whose entry a sweep already took is reported by its own instance", async () => {
    const c = cluster();
    const x = c.open();
    await linked();
    await x.beat();
    x.record("vik", "s-vik");
    await eventually(async () => (await probe.exists(c.key("online:vik"))) === 1, "the entry");
    await probe.del(c.key("online:vik"));
    const reported: [string[], Date | null][] = [];
    x.onLost((ids, at) => reported.push([ids, at]));
    const leaveAt = Date.now();
    await x.leave();
    assert.equal(x.forget("vik", "s-vik"), true);
    await eventually(async () => reported.length > 0, "the departure to be reported");
    const [[ids, at]] = reported as [[string[], Date | null]];
    assert.deepEqual(ids, ["vik"]);
    assert.ok(at && Math.abs(at.getTime() - leaveAt) < 2_000, `reported as leaving at ${at?.toISOString()}`);
  });

  test("an account whose clear has not landed is shown offline by its own instance", async () => {
    const c = cluster();
    let gate: Promise<void> | null = null;
    let release = () => {};
    const x = openPresenceStore({ ns: c.ns, heartbeat: false, hooks: { beforeExec: async () => void (await gate) } });
    opened.push(x);
    try {
      await linked();
      await x.beat();
      x.record("wes", "s-wes");
      await eventually(async () => (await probe.exists(c.key("online:wes"))) === 1, "the entry");
      gate = new Promise((resolve) => (release = resolve));
      assert.equal(x.forget("wes", "s-wes"), false);
      assert.equal(await probe.exists(c.key("online:wes")), 1, "the clear was not held");
      assert.deepEqual([...(await x.shownOnline(["wes"]))], [], "an account gone from here was shown online, so its friends never hear it left");
      assert.deepEqual([...(await x.locate(["wes"]))], []);
    } finally {
      release();
    }
  });

  test("a departure before leave()'s mark has landed is cleared at once; one after it is left to the sweep and shown online until then", async () => {
    const c = cluster();
    const [peer, x] = [c.open(), c.open()];
    await linked();
    await Promise.all([peer.beat(), x.beat()]);
    x.record("early", "s-early");
    x.record("late", "s-late");
    await eventually(async () => (await peer.locate(["early", "late"])).size === 2, "the entries");
    const leaving = x.leave();
    assert.equal(x.forget("early", "s-early"), false, "a departure was left to a sweep while peers could still read its instance alive");
    assert.deepEqual([...(await x.locate(["late"]))], [], "a leaving instance reads its own account as connected");
    await leaving;
    assert.equal(x.forget("late", "s-late"), true);
    assert.deepEqual([...(await x.shownOnline(["early", "late"]))], ["late"]);
    assert.deepEqual([...(await peer.locate(["late"]))], [], "a peer reads a left instance's account as connected");
    await eventually(async () => (await probe.exists(c.key("online:early"))) === 0, "the early departure's clear");
  });

  test("an entry naming a left instance that never handed its socket to the sweep is not shown online", async () => {
    const c = cluster();
    const [peer, x] = [c.open(), c.open()];
    await linked();
    await Promise.all([peer.beat(), x.beat()]);
    x.record("una", "s-una");
    await eventually(async () => (await peer.locate(["una"])).has("una"), "the entry");
    await x.leave();
    await settleInFlight(5_000);
    await probe.set(c.key("online:stale"), `${x.id}|s-stale|1`);
    assert.deepEqual([...(await peer.shownOnline(["una", "stale"]))], ["una"], "a stale entry naming a left instance was shown online, so no notice ever tells its friends");
  });

  test("a retried clear for an account's old socket never drops the clear its newer socket still owes", async () => {
    const c = cluster();
    const proxy = await startProxy(targetOf(redisUrl, 6379));
    let gate: Promise<void> | null = null;
    let release = () => {};
    let held = false;
    let failNext = false;
    const beforeExec = async (keys: string[]) => {
      if (keys.includes(c.key("online:ada"))) {
        held = true;
        await gate;
      } else if (failNext && keys.includes(c.key("online:rio"))) {
        failNext = false;
        throw new Error("the clear is refused");
      }
    };
    try {
      const x = openPresenceStore({ ns: c.ns, url: viaProxy(redisUrl, proxy), heartbeat: false, hooks: { beforeExec } });
      opened.push(x);
      await linked();
      await x.beat();
      x.record("ada", "s-ada");
      x.record("rio", "s-rio-1");
      await eventually(async () => (await probe.exists(c.key("online:ada"))) + (await probe.exists(c.key("online:rio"))) === 2, "the entries");
      proxy.refuse(true);
      await eventually(() => x.locate(["rio"]).then(() => false, () => true), "reads to fail");
      x.forget("ada", "s-ada");
      x.forget("rio", "s-rio-1");
      await settleInFlight(10_000);
      gate = new Promise((resolve) => (release = resolve));
      proxy.refuse(false);
      await eventually(() => x.locate(["rio"]).then(() => true, () => false), "the link to come back");
      await eventually(async () => held, "the retry to reach the first account");
      x.record("rio", "s-rio-2");
      await eventually(async () => (await probe.get(c.key("online:rio")))?.includes("s-rio-2") ?? false, "the newer socket's entry");
      failNext = true;
      x.forget("rio", "s-rio-2");
      release();
      await settleInFlight(10_000);
      assert.equal(failNext, false, "the newer socket's clear was never tried");
      await x.beat();
      assert.equal(await probe.exists(c.key("online:rio")), 0, "the newer socket's failed clear was dropped by the old one's retry, so its entry stays for good");
    } finally {
      release();
      await closeWithStores(proxy);
    }
  });

  test("a departure after leave() whose entry cannot be read is reported by its own instance, not left online for good", async () => {
    const c = cluster();
    const proxy = await startProxy(targetOf(redisUrl, 6379));
    try {
      const peer = c.open();
      const x = openPresenceStore({ ns: c.ns, url: viaProxy(redisUrl, proxy), heartbeat: false });
      opened.push(x);
      await linked();
      await Promise.all([peer.beat(), x.beat()]);
      x.record("yan", "s-yan");
      await eventually(async () => (await peer.locate(["yan"])).has("yan"), "the entry");
      const here: string[] = [];
      x.onLost((ids) => here.push(...ids));
      await x.leave();
      proxy.refuse(true);
      await eventually(() => x.locate(["yan"]).then(() => false, () => true), "reads to fail");
      assert.equal(x.forget("yan", "s-yan"), true);
      await settleInFlight(10_000);
      assert.deepEqual(here, ["yan"], "a departure whose entry could not be read was never reported");
    } finally {
      await closeWithStores(proxy);
    }
  });

  test("a crashed instance's accounts are reported with when each connected", async () => {
    const c = cluster();
    const [peer, dead] = [c.open(), c.open()];
    await linked();
    await Promise.all([peer.beat(), dead.beat()]);
    const before = Date.now();
    dead.record("zed", "s-zed");
    await eventually(async () => (await peer.locate(["zed"])).has("zed"), "the entry");
    const reported: [string[], Date | null, ReadonlyMap<string, Date>][] = [];
    peer.onLost((ids, at, connectedAt) => reported.push([ids, at, connectedAt]));
    await probe.del(c.key(`instance:${dead.id}`));
    await peer.beat();
    const [[ids, at, connectedAt]] = reported as [[string[], Date | null, ReadonlyMap<string, Date>]];
    assert.deepEqual([ids, at], [["zed"], null]);
    const connected = connectedAt.get("zed");
    assert.ok(connected && Math.abs(connected.getTime() - before) < 2_000, `connected at ${connected?.toISOString()}`);
  });

  test("a crashed instance's seat whose account reconnected elsewhere before the sweep is reported, and the account is not", async () => {
    const c = cluster();
    const [peer, dead] = [c.open(), c.open()];
    await linked();
    await Promise.all([peer.beat(), dead.beat()]);
    dead.record("hana", "s-old");
    dead.seat("s-old", "room-h");
    await eventually(async () => (await probe.exists(c.key("table:s-old"))) === 1, "the seat");
    await eventually(async () => (await peer.locate(["hana"])).get("hana")?.socket === "s-old", "the first connection's entry");
    const firstAt = BigInt((await probe.get(c.key("online:hana")))!.split("|")[2]!);
    peer.record("hana", "s-new");
    await eventually(async () => (await peer.locate(["hana"])).get("hana")?.socket === "s-new", "the reconnect's entry");
    const reported: [string[], [string, string][], number | undefined][] = [];
    peer.onLost((ids, _, connectedAt, seats) => reported.push([ids, [...seats], connectedAt.get("hana")?.getTime()]));

    dead.close();
    await probe.del(c.key(`instance:${dead.id}`));
    await Promise.all([peer.beat(), peer.beat()]);

    // Stamped with the old socket's connect, so a seat lost there is ordered behind a rejoin from the new one.
    assert.deepEqual(
      reported,
      [[[], [["hana", "room-h"]], Number(firstAt / 1000n)]],
      "the seat was held for good, reported twice or unstamped, or its account told offline"
    );
    assert.equal(await probe.exists(c.key("table:s-old")), 0);
    assert.equal((await peer.locate(["hana"])).get("hana")?.socket, "s-new", "the account's new entry was swept");
  });

  test("a dead instance's list left as a set, by an earlier version or a bad write, stops no beat from sweeping the others", async () => {
    const c = cluster();
    const [peer, dead] = [c.open(), c.open()];
    await linked();
    await Promise.all([peer.beat(), dead.beat()]);
    dead.record("ines", "s-ines");
    await eventually(async () => (await peer.locate(["ines"])).has("ines"), "the entry");
    await probe.sAdd(c.key("instances"), ["old-version", "bad"]);
    await probe.sAdd(c.key("instance-users:old-version"), "olga");
    await probe.sAdd(c.key("instance-sockets:bad"), "bea");
    const reported: string[] = [];
    peer.onLost((ids) => reported.push(...ids));

    dead.close();
    await probe.del(c.key(`instance:${dead.id}`));
    const failed = await scraped("presence_sweeps_failed_total");
    await peer.beat();

    assert.deepEqual(reported, ["ines"], "a dead instance after the set was never swept");
    assert.equal((await scraped("presence_sweeps_failed_total")) - failed, 1, "the sweep that failed was not counted");
    assert.equal(await probe.sIsMember(c.key("instances"), "old-version"), 0, "an earlier version's list is read by this one");
    assert.equal(await probe.exists(c.key("instance-users:old-version")), 0, "an earlier version's list outlived its instance");
  });

  test("an instance swept while its liveness lapsed puts its accounts back on its next beat", async () => {
    const c = cluster();
    const [a, stalled] = [c.open(), c.open()];
    await linked();
    await Promise.all([a.beat(), stalled.beat()]);
    stalled.record("dora", "s-dora");
    stalled.seat("s-dora", "room-s");
    await eventually(async () => (await a.locate(["dora"])).has("dora"), "the entry");

    await probe.del(c.key(`instance:${stalled.id}`));
    await a.beat();
    assert.equal((await a.locate(["dora"])).has("dora"), false, "the sweep did not run");

    await stalled.beat();
    await eventually(async () => (await a.locate(["dora"], { tables: true })).get("dora")?.table === "room-s", "the entry to come back");
    assert.equal((await probe.hGet(c.key(`instance-sockets:${stalled.id}`), "dora"))?.split("|")[0], "s-dora");
  });

  test("the social version moves with each change, and with the store's lifetime", async () => {
    const c = cluster();
    const x = c.open();
    await linked();
    await x.beat();
    const first = await x.social("fay");
    assert.ok(first, "no version for an account with no change yet");
    x.bumpSocial(["fay", "gil"]);
    const second = await eventually(async () => {
      const now = await x.social("fay");
      return now !== first ? now : null;
    }, "the version to move");
    assert.notEqual(await x.social("gil"), first);
    // A counter per account ever would outlive every account: each bumped key carries a TTL.
    for (const userId of ["fay", "gil"]) {
      const ttl = await probe.pTTL(c.key(`social:${userId}`));
      assert.ok(ttl > 0 && ttl <= SOCIAL_TTL_MS, `social:${userId} has no expiry (pTTL ${ttl})`);
    }
    // A bump refreshes the expiry, not just sets it once: a counter a minute
    // from expiring is pushed back out to the full TTL by its next change, so
    // an active account's version never restarts under a held comparison.
    await probe.pExpire(c.key("social:gil"), SOCIAL_TTL_MS - 60_000);
    const aged = await x.socialAgeMs("gil");
    assert.ok(aged !== null && aged >= 60_000 && aged < 90_000, `a change a minute old reads as ${aged} ms old`);
    await probe.pExpire(c.key("social:gil"), 60_000);
    assert.ok((await probe.pTTL(c.key("social:gil"))) <= 60_000);
    x.bumpSocial(["gil"]);
    await eventually(
      async () => (await probe.pTTL(c.key("social:gil"))) > SOCIAL_TTL_MS - 60_000,
      "the bump to refresh the social counter's expiry"
    );
    assert.ok((await x.socialAgeMs("gil"))! < 60_000, "a change just made reads as an old one");
    // Expiry restarts the count under the same epoch, and the next change still moves the version.
    await probe.pExpire(c.key("social:fay"), 1);
    await eventually(async () => (await probe.exists(c.key("social:fay"))) === 0, "the counter to expire");
    const expired = await x.social("fay");
    assert.ok(expired && expired !== second, "an expired counter read as the version before it");
    assert.equal(await x.socialAgeMs("fay"), null, "a mark no longer held was given an age");
    x.bumpSocial(["fay"]);
    await eventually(async () => (await x.social("fay")) !== expired, "the version to move after expiry");
    await probe.del(c.key("social-epoch"));
    assert.equal(await x.social("fay"), null, "a version read with no lifetime cannot be compared");
    await x.beat();
    const third = await x.social("fay");
    assert.ok(third && third !== second, "a version after the store lost its lifetime matched one from before");
  });

  test("with Redis stopped, both sweeps and a restore's presence answer null, and nothing is disposed or woken", async (t) => {
    const c = cluster();
    const proxy = await startProxy(targetOf(redisUrl, 6379));
    t.after(() => closeWithStores(proxy));
    const store = openPresenceStore({ ns: c.ns, url: viaProxy(redisUrl, proxy), heartbeat: false });
    opened.push(store);
    await linked();
    store.record("ana", "s-ana");
    proxy.refuse(true);
    await eventually(() => store.locate(["ana"]).then(() => false, () => true), "reads to fail");

    const presence = storePresence((ids, opts) => store.locate(ids, opts));
    const { rt } = recordingRuntime({ presence });
    const ROOM = `stopped-${randomUUID()}`;
    const seats = ["Ana", "Besi"].map((name, i) => ({ name, type: "human" as const, id: `player_${i}` }));
    activeGames.set(ROOM, onlineTable({ roomId: ROOM, playerMap: { 0: "ana", 1: "besi" }, matchOver: true, gameState: { ...startRound(seats, "free_for_all"), roundOver: true } }));
    t.after(() => activeGames.delete(ROOM));
    t.mock.method(activeGameStore, "listResumable", async () => [{ roomId: `${ROOM}-asleep`, userIds: ["ana"], matchOver: false, pending: false }]);
    const routed = t.mock.method(rt, "route", async () => ({ ok: true }));

    assert.equal(await presence.tablePresence(ROOM, ["ana", "besi"]), null, "a restore would read nobody at the table");
    await sweepFinishedTables(rt);
    assert.equal(activeGames.has(ROOM), true, "a finished table was disposed on a store that did not answer");
    await resumeOrphanedTables(rt);
    assert.equal(routed.mock.callCount(), 0, "a table was woken on a store that did not answer");
    proxy.refuse(false);
  });

  test("a clear whose link reconnects between its WATCH and its EXEC is tried again, not dropped", { timeout: 180_000 }, async () => {
    const c = cluster();
    const link = await startProxy(targetOf(redisUrl, 6379));
    let cut = false;
    const x = openPresenceStore({
      ns: c.ns,
      url: viaProxy(redisUrl, link),
      heartbeat: false,
      hooks: { beforeExec: async () => {
        if (cut) return;
        cut = true;
        link.refuse(true);
        await eventually(() => x.locate(["probe"]).then(() => false, () => true), "the cut link to go down");
        link.refuse(false);
        // Both of the store's links, its guarded one included, named to Redis again: past their handshake.
        await eventually(async () => {
          const ports = link.links.filter((l) => !l.dead).map((l) => l.server.localPort);
          const named = ((await probe.sendCommand(["CLIENT", "LIST"])) as string)
            .split("\n")
            .filter((line) => line.includes("name=murlan-presence") && ports.some((p) => line.includes(`addr=127.0.0.1:${p} `)));
          return ports.length >= 2 && named.length >= 2;
        }, "both cut links to come back");
        await eventually(() => x.locate(["probe"]).then(() => true, () => false), "the cut link to answer");
      } },
    });
    opened.push(x);
    try {
      await eventually(() => x.beat().then(() => true, () => false), "a first beat");
      x.record("hal", "s-hal");
      await eventually(async () => (await probe.exists(c.key("online:hal"))) === 1, "the entry");
      x.forget("hal", "s-hal");
      // Driven as the heartbeat would: a clear the cut failed outright is retried there, and one read as done never is.
      await eventually(async () => {
        await x.beat().catch(() => {});
        return (await probe.exists(c.key("online:hal"))) === 0;
      }, "the clear the cut interrupted to land", 15_000);
      assert.equal(cut, true, "the link was never cut between WATCH and EXEC");
    } finally {
      await closeWithStores(link);
    }
  });

  test("an instance whose players a peer swept during its lapse says they are back", async () => {
    const c = cluster();
    const [a, stalled] = [c.open(), c.open()];
    await linked();
    await Promise.all([a.beat(), stalled.beat()]);
    stalled.record("ivo", "s-ivo");
    await eventually(async () => (await a.locate(["ivo"])).has("ivo"), "the entry");
    const lostHere: string[] = [];
    const back: string[] = [];
    a.onLost((ids) => lostHere.push(...ids));
    stalled.onRestored((ids) => back.push(...ids));

    await probe.del(c.key(`instance:${stalled.id}`));
    await a.beat();
    assert.deepEqual(lostHere, ["ivo"], "the sweep did not tell anyone the account went");
    await stalled.beat();
    assert.deepEqual(back, ["ivo"], "the instance did not say its account is back");
    assert.equal((await a.locate(["ivo"])).has("ivo"), true);
  });

  test("a beat that finds this instance's list gone says back only the accounts whose connect had landed, never one still connecting", async () => {
    const c = cluster();
    let land!: () => void;
    const connecting = new Promise<void>((resolve) => (land = resolve));
    const x = openPresenceStore({ ns: c.ns, heartbeat: false, hooks: { beforeConnect: () => connecting } });
    opened.push(x);
    await linked();
    await x.beat();
    const back: string[] = [];
    x.onRestored((ids) => back.push(...ids));

    x.record("gil", "s-gil");
    await x.beat();
    assert.deepEqual(back, [], "an account still connecting was said to be back, and its friends were read again");

    land();
    await settleInFlight(5_000);
    assert.equal((await x.locate(["gil"])).get("gil")?.socket, "s-gil", "the connect never landed");
    await probe.del(c.key(`instance-sockets:${x.id}`));
    await x.beat();
    assert.deepEqual(back, ["gil"], "an account whose list a sweep took was not said to be back");
  });

  test("a mark that could not reach Redis is made on the next beat", async () => {
    const c = cluster();
    const proxy = await startProxy(targetOf(redisUrl, 6379));
    try {
      const x = openPresenceStore({ ns: c.ns, url: viaProxy(redisUrl, proxy), heartbeat: false });
      opened.push(x);
      await linked();
      await x.beat();
      const first = await x.social("kim");
      proxy.refuse(true);
      await eventually(() => x.locate(["kim"]).then(() => false, () => true), "reads to fail");
      x.bumpSocial(["kim"]);
      proxy.refuse(false);
      await eventually(() => x.beat().then(() => true, () => false), "a beat to land");
      assert.notEqual(await x.social("kim"), first, "the mark made while Redis was away was never made");
    } finally {
      await closeWithStores(proxy);
    }
  });

  test("a refill whose socket went during its awaits writes nothing", async () => {
    const c = cluster();
    const link = await startProxy(targetOf(redisUrl, 6379));
    let x: PresenceStore | undefined;
    x = openPresenceStore({
      ns: c.ns,
      url: viaProxy(redisUrl, link),
      heartbeat: false,
      hooks: { beforeRefill: async (userId) => void (userId === "lea" && x?.forget("lea", "s-lea")) },
    });
    opened.push(x);
    try {
      await eventually(() => x.beat().then(() => true, () => false), "a first beat");
      link.refuse(true);
      await eventually(() => x.locate(["probe"]).then(() => false, () => true), "the link down");
      x.record("lea", "s-lea");
      link.refuse(false);
      await eventually(async () => {
        await x.beat().catch(() => {});
        return x.locate(["probe"]).then(() => true, () => false);
      }, "the link back and a beat landed");
      await x.beat();
      assert.equal(await probe.exists(c.key("online:lea")), 0, "a socket that went was put back online");
    } finally {
      await closeWithStores(link);
    }
  });

  /** A store counting its guarded transactions over presence entries, with `race` run before each. */
  function refilling(c: ReturnType<typeof cluster>, race: (keys: string[]) => Promise<void> = async () => {}) {
    const execs: string[][] = [];
    const x = openPresenceStore({
      ns: c.ns,
      heartbeat: false,
      hooks: { beforeExec: async (keys) => {
        if (!keys.every((k) => k.startsWith(c.key("online:")))) return;
        execs.push(keys);
        await race(keys);
      } },
    });
    opened.push(x);
    return { x, execs };
  }

  test("a full chunk of lost entries is put back in one transaction", async () => {
    const c = cluster();
    const { x, execs } = refilling(c);
    await linked();
    await x.beat();
    const users = Array.from({ length: HEAL_CHUNK }, (_, i) => `h${i}`);
    for (const u of users) x.record(u, `s-${u}`);
    await eventually(async () => (await probe.exists(users.map((u) => c.key(`online:${u}`)))) === users.length, "every entry written");
    await probe.del(users.map((u) => c.key(`online:${u}`)));
    execs.length = 0;

    await x.beat();
    assert.deepEqual(execs.map((keys) => keys.length), [HEAL_CHUNK], "the chunk was not put back as one transaction");
    assert.equal(await probe.exists(users.map((u) => c.key(`online:${u}`))), users.length, "an entry of the chunk was not put back");
  });

  test("a chunk's refill leaves an entry written newer while it ran, and still puts back the rest", async () => {
    const c = cluster();
    const users = ["ova", "pia", "quin"];
    let racing = false;
    let newer = "";
    const { x } = refilling(c, async (keys) => {
      if (!racing || newer || !keys.includes(c.key("online:pia"))) return;
      const [seconds, micros] = (await probe.sendCommand(["TIME"])) as [string, string];
      newer = `elsewhere|s-newer|${BigInt(seconds) * 1_000_000n + BigInt(micros) + 60_000_000n}`;
      await probe.set(c.key("online:pia"), newer);
    });
    await linked();
    await x.beat();
    for (const u of users) x.record(u, `s-${u}`);
    await eventually(async () => (await probe.exists(users.map((u) => c.key(`online:${u}`)))) === users.length, "every entry written");
    await probe.del(users.map((u) => c.key(`online:${u}`)));
    racing = true;

    await x.beat();
    assert.notEqual(newer, "", "no refill watching the raced entry ever reached its EXEC");
    assert.equal(await probe.get(c.key("online:pia")), newer, "the refill wrote over an entry written newer than its own");
    for (const u of ["ova", "quin"]) assert.match((await probe.get(c.key(`online:${u}`))) ?? "", new RegExp(`^${x.id}\\|s-${u}\\|`), `${u} was not put back`);
  });

  test("a sweep that fails part-way still reports the accounts it already cleared", async () => {
    const c = cluster();
    const users = Array.from({ length: 150 }, (_, i) => `w${i}`);
    const dead = c.open();
    let batches = 0;
    const a = openPresenceStore({
      ns: c.ns,
      heartbeat: false,
      hooks: { beforeExec: async (keys) => {
        if (keys.length > 1 && keys[0] === c.key(`instance:${dead.id}`) && ++batches === 2) throw new Error("the link went before the second batch");
      } },
    });
    opened.push(a);
    await linked();
    await Promise.all([a.beat(), dead.beat()]);
    for (const u of users) dead.record(u, `s-${u}`);
    await eventually(async () => (await a.locate(users)).size === users.length, "the dead instance's entries");
    const reported: string[] = [];
    a.onLost((ids) => reported.push(...ids));
    dead.close();
    await probe.del(c.key(`instance:${dead.id}`));
    await a.beat();
    assert.equal(reported.length, 100, "the first batch's accounts were cleared and their friends never told");
    assert.equal(await probe.exists(reported.map((u) => c.key(`online:${u}`))), 0);
  });
});
