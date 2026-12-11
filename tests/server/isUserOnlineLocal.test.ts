// A player connected to this instance is online whatever the store says: a read rejects while
// Redis is unreachable, and the seat grace must not unseat them for that.
import { test } from "node:test";
import assert from "node:assert/strict";
import { storePresence } from "../../server/socket/socketOutbox.ts";
import { socketRoomMap, userSocketMap } from "../../server/game/gameRoom.ts";
import { isShownOnline, shownOnlineAmong } from "../../server/socket/socketRegistry.ts";

const USER = "online-here";

const storeThatFails = () => storePresence(() => Promise.reject(new Error("Redis unreachable")));

test("a user with a socket on this instance is online when the store does not answer", async (t) => {
  userSocketMap.set(USER, "local-socket");
  t.after(() => userSocketMap.delete(USER));
  assert.equal(await storeThatFails().isOnline(USER), true);
});

test("a user with no socket here is offline when the store does not answer", async () => {
  assert.equal(await storeThatFails().isOnline("nobody-here"), false);
});

test("a user with no socket here is online when the store has an entry for them on a peer that is up", async () => {
  const presence = storePresence(async (ids) => new Map(ids.map((id) => [id, { instance: "b", socket: "s" }])), undefined, async (instances) => new Set(instances));
  assert.equal(await presence.isOnline("elsewhere"), true);
});

test("a store that does not answer is no one's list of who is connected", async () => {
  assert.equal(await storeThatFails().onlineAmong(["a", "b"]), null);
  assert.equal(await storeThatFails().tablePresence("room", ["a"]), null);
});

test("an account connected here is online and at its table here before the store has its entry", async (t) => {
  userSocketMap.set(USER, "local-socket");
  socketRoomMap.set("local-socket", "room-here");
  t.after(() => {
    userSocketMap.delete(USER);
    socketRoomMap.delete("local-socket");
  });
  const presence = storePresence(async () => new Map());
  assert.deepEqual([...(await presence.onlineAmong([USER, "elsewhere"]))!], [[USER, true], ["elsewhere", false]]);
  assert.deepEqual(await presence.tablePresence("room-here", [USER]), { online: new Map([[USER, true]]), atTable: new Map([[USER, true]]) });
});

test("an account with a socket here sits where that socket does: a store entry seating it elsewhere is stale", async (t) => {
  userSocketMap.set(USER, "local-socket");
  socketRoomMap.set("local-socket", "room-here");
  t.after(() => {
    userSocketMap.delete(USER);
    socketRoomMap.delete("local-socket");
  });
  const presence = storePresence(async (ids) => new Map(ids.map((id) => [id, { instance: "killed", socket: "s-old", table: "room-before" }])), undefined, async () => new Set());
  assert.equal(await presence.isAtTable(USER, "room-before"), false);
  const table = await presence.tablePresence("room-before", [USER]);
  assert.deepEqual([...table!.online], [[USER, true]]);
  assert.deepEqual([...table!.atTable], [], "the stale entry's table was read as a seat");
});

test("an account on a peer not both heard and subscribed leaves the answer open: killed, between subscriptions or just booted, it is read neither as connected nor as gone", async () => {
  const at = new Map([["on-unconfirmed", "unconfirmed"], ["on-live", "live"]]);
  const presence = storePresence(
    async (ids) => new Map(ids.flatMap((id) => (at.has(id) ? [[id, { instance: at.get(id)!, socket: `s-${id}` }]] : []))),
    undefined,
    async (instances) => new Set(instances.filter((instance) => instance === "live"))
  );
  assert.deepEqual(
    [...(await presence.onlineAmong(["on-unconfirmed", "on-live", "nowhere"]))!],
    [["on-unconfirmed", null], ["on-live", true], ["nowhere", false]],
    "one account on an unconfirmed peer left every account unanswered"
  );
});

test("a read naming accounts on three peers asks which are up once, for all three", async () => {
  const asked: unknown[] = [];
  const presence = storePresence(
    async (ids) => new Map(ids.map((id) => [id, { instance: `peer-${id}`, socket: `s-${id}` }])),
    undefined,
    async (instances) => {
      asked.push(instances);
      return new Set(instances);
    }
  );
  assert.equal((await presence.tablePresence("room", ["a", "b", "c", "a"]))?.online.size, 3);
  assert.deepEqual(asked, [["peer-a", "peer-b", "peer-c"]], "the peers were asked about one at a time");
});

test("a seat on a killed peer, its entry not yet swept, is neither connected nor gone in all four answers", async () => {
  const ROOM = "room-elsewhere";
  const at = new Map([["on-killed", "killed"], ["on-unreadable", "unreadable"], ["on-live", "live"]]);
  const presence = storePresence(
    async (ids) => new Map(ids.flatMap((id) => (at.has(id) ? [[id, { instance: at.get(id)!, socket: `s-${id}`, table: ROOM }]] : []))),
    undefined,
    async (instances) => {
      if (instances.includes("unreadable")) throw new Error("subscriptions unreadable");
      return new Set(instances.filter((instance) => instance === "live"));
    }
  );
  for (const seat of ["on-killed", "on-unreadable"]) {
    assert.equal(await presence.isOnline(seat), null, seat);
    assert.equal(await presence.isAtTable(seat, ROOM), null, seat);
    assert.equal(await presence.isAtTable(seat, "another-room"), false, seat);
    const table = await presence.tablePresence(ROOM, [seat, "nowhere"]);
    assert.deepEqual([...table!.online], [[seat, null]], seat);
    assert.deepEqual([...table!.atTable], [[seat, null]], seat);
    assert.deepEqual([...(await presence.onlineAmong([seat]))!], [[seat, null]], seat);
  }
  assert.equal(await presence.isOnline("on-live"), true);
  assert.equal(await presence.isAtTable("on-live", ROOM), true);
  assert.deepEqual([...(await presence.tablePresence(ROOM, ["on-live"]))!.atTable], [["on-live", true]]);
  assert.deepEqual([...(await presence.onlineAmong(["on-live"]))!], [["on-live", true]]);
});

test("with presence not open, a friend is shown online only from this instance's sockets, and the read never rejects", async (t) => {
  userSocketMap.set(USER, "local-socket");
  t.after(() => userSocketMap.delete(USER));
  assert.deepEqual([...(await shownOnlineAmong([USER, "elsewhere"]))], [USER]);
  assert.equal(await isShownOnline("elsewhere"), false);
});
