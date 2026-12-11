// The lobby grace expires on the instance that saw the socket go; the player may be back at the
// table through another instance, which only presence can say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { storePresence } from "../../server/socket/socketOutbox.ts";
import { armLobbyGrace } from "../../server/socket/socketTable.ts";
import { clearLobbyGrace, pending, seatKey } from "../../server/game/gameTimers.ts";
import { INSTANCE_TTL_MS } from "../../server/store/presence.ts";
import { installClock } from "../../server/http/clock.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { socketRoomMap, userSocketMap } from "../../server/game/gameRoom.ts";
import { scraped } from "../helpers/scrape.ts";

const ROOM = "lobby-grace-cluster-room";
const USER = "back-elsewhere";

test("a seat whose player is not back when the lobby grace runs out is released and counted", async (t) => {
  const expiries: (() => void)[] = [];
  const restoreClock = installClock({ now: () => 0, setTimeout: (fn) => expiries.push(fn), clearTimeout: () => {} });
  t.after(() => {
    restoreClock();
    clearLobbyGrace(ROOM, USER);
  });
  const released = t.mock.method(roomStore, "releaseSeat", async () => null);
  const { rt } = recordingRuntime();
  const before = await scraped("graces_expired_total", { grace: "lobby" });

  armLobbyGrace(rt, ROOM, USER);
  expiries[0]();
  for (let i = 0; i < 20 && released.mock.callCount() === 0; i++) await new Promise((r) => setImmediate(r));

  assert.equal(released.mock.callCount(), 1, "the seat was not released");
  assert.equal((await scraped("graces_expired_total", { grace: "lobby" })) - before, 1);
});

test("a seat is kept for a player back at the table on another instance", async (t) => {
  const before = await scraped("graces_expired_total");
  t.after(async () => assert.equal((await scraped("graces_expired_total")) - before, 0, "a kept seat counted as expired"));
  const expiries: (() => void)[] = [];
  const restoreClock = installClock({ now: () => 0, setTimeout: (fn) => expiries.push(fn), clearTimeout: () => {} });
  t.after(() => {
    restoreClock();
    clearLobbyGrace(ROOM, USER);
  });
  const released = t.mock.method(roomStore, "releaseSeat", async () => null);
  const { rt } = recordingRuntime({
    presence: storePresence(async () => new Map([[USER, { instance: "elsewhere", socket: "s", table: ROOM }]]), undefined, async (instances) => new Set(instances)),
  });

  const asked = t.mock.method(rt.presence, "isAtTable");

  armLobbyGrace(rt, ROOM, USER);
  assert.equal(expiries.length, 1);
  expiries[0]();
  assert.equal(await asked.mock.calls[0]?.result, true, "the expiry did not find the player at the table");

  assert.equal(released.mock.callCount(), 0, "the seat was released from under a player at the table");
});

test("a seat is kept for a player at the table through a peer not confirmed up, which may be between subscriptions, and asked about again once that peer's entries would have lapsed", async (t) => {
  const expiries: { fn: () => void; ms: number }[] = [];
  const restoreClock = installClock({ now: () => 0, setTimeout: (fn, ms) => expiries.push({ fn, ms }), clearTimeout: () => {} });
  t.after(() => {
    restoreClock();
    clearLobbyGrace(ROOM, USER);
  });
  const released = t.mock.method(roomStore, "releaseSeat", async () => null);
  let entry = new Map([[USER, { instance: "unconfirmed", socket: "s", table: ROOM }]]);
  const { rt } = recordingRuntime({ presence: storePresence(async () => entry, undefined, async () => new Set()) });
  const asked = t.mock.method(rt.presence, "isAtTable");

  armLobbyGrace(rt, ROOM, USER);
  expiries[0]!.fn();
  assert.equal(await asked.mock.calls[0]?.result, null);
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(released.mock.callCount(), 0, "the seat was released from under a player who may still be at the table");
  assert.equal(pending("lobbyGrace", seatKey(ROOM, USER)), true, "nothing asks again: the seat is held for good");
  assert.equal(expiries[1]?.ms, INSTANCE_TTL_MS);

  entry = new Map();
  expiries[1]!.fn();
  for (let i = 0; i < 20 && released.mock.callCount() === 0; i++) await new Promise((r) => setImmediate(r));
  assert.equal(released.mock.callCount(), 1, "the seat was not released once the player was known away");
});

test("a seat is kept for a player at the table here when presence does not answer", async (t) => {
  const expiries: (() => void)[] = [];
  const restoreClock = installClock({ now: () => 0, setTimeout: (fn) => expiries.push(fn), clearTimeout: () => {} });
  userSocketMap.set(USER, "local-socket");
  socketRoomMap.set("local-socket", ROOM);
  t.after(() => {
    restoreClock();
    clearLobbyGrace(ROOM, USER);
    userSocketMap.delete(USER);
    socketRoomMap.delete("local-socket");
  });
  const released = t.mock.method(roomStore, "releaseSeat", async () => null);
  const { rt } = recordingRuntime({ presence: storePresence(() => Promise.reject(new Error("Redis unreachable"))) });

  const asked = t.mock.method(rt.presence, "isAtTable");

  armLobbyGrace(rt, ROOM, USER);
  expiries[0]();
  assert.equal(await asked.mock.calls[0]?.result, true, "the expiry did not find the player at the table");

  assert.equal(released.mock.callCount(), 0, "a failed presence read released a player sitting on this instance");
});
