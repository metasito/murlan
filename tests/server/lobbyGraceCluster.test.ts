// The lobby grace expires on the instance that saw the socket go; the player may be back at the
// table through another instance, which only presence can say.
import { test, type TestContext } from "node:test";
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
import { turns } from "../helpers/turns.ts";

const ROOM = "lobby-grace-cluster-room";
const USER = "back-elsewhere";

/** The player's grace armed on a clock whose timers the test fires by hand, over what `presence` answers. */
function armed(t: TestContext, presence?: ReturnType<typeof storePresence>) {
  const expiries: { fn: () => void; ms: number }[] = [];
  const restoreClock = installClock({ now: () => 0, setTimeout: (fn, ms) => expiries.push({ fn, ms }), clearTimeout: () => {} });
  t.after(() => {
    restoreClock();
    clearLobbyGrace(ROOM, USER);
  });
  const released = t.mock.method(roomStore, "releaseSeat", async () => null);
  const { rt } = recordingRuntime(presence && { presence });
  const asked = t.mock.method(rt.presence, "isAtTable");
  armLobbyGrace(rt, ROOM, USER);
  assert.equal(expiries.length, 1);
  return {
    expiries,
    released,
    /** What the expiry was told when it asked whether the player is at the table. */
    expire: () => {
      expiries[0]!.fn();
      return asked.mock.calls[0]?.result;
    },
  };
}

test("a seat whose player is not back when the lobby grace runs out is released and counted", async (t) => {
  const before = await scraped("graces_expired_total", { grace: "lobby" });
  const { released, expire } = armed(t);

  void expire();
  await turns();

  assert.equal(released.mock.callCount(), 1, "the seat was not released");
  assert.equal((await scraped("graces_expired_total", { grace: "lobby" })) - before, 1);
});

test("a seat is kept for a player back at the table on another instance", async (t) => {
  const before = await scraped("graces_expired_total");
  t.after(async () => assert.equal((await scraped("graces_expired_total")) - before, 0, "a kept seat counted as expired"));
  const located = new Map([[USER, { instance: "elsewhere", socket: "s", table: ROOM }]]);
  const { released, expire } = armed(t, storePresence(async () => located, undefined, async (instances) => new Set(instances)));

  assert.equal(await expire(), true, "the expiry did not find the player at the table");
  assert.equal(released.mock.callCount(), 0, "the seat was released from under a player at the table");
});

test("a seat is kept for a player at the table through a peer not confirmed up, which may be between subscriptions, and asked about again once that peer's entries would have lapsed", async (t) => {
  let entry = new Map([[USER, { instance: "unconfirmed", socket: "s", table: ROOM }]]);
  const { expiries, released, expire } = armed(t, storePresence(async () => entry, undefined, async () => new Set()));

  assert.equal(await expire(), null);
  await turns();
  assert.equal(released.mock.callCount(), 0, "the seat was released from under a player who may still be at the table");
  assert.equal(pending("lobbyGrace", seatKey(ROOM, USER)), true, "nothing asks again: the seat is held for good");
  assert.equal(expiries[1]?.ms, INSTANCE_TTL_MS);

  entry = new Map();
  expiries[1]!.fn();
  await turns();
  assert.equal(released.mock.callCount(), 1, "the seat was not released once the player was known away");
});

test("a seat is kept for a player at the table here when presence does not answer", async (t) => {
  userSocketMap.set(USER, "local-socket");
  socketRoomMap.set("local-socket", ROOM);
  t.after(() => {
    userSocketMap.delete(USER);
    socketRoomMap.delete("local-socket");
  });
  const { released, expire } = armed(t, storePresence(() => Promise.reject(new Error("Redis unreachable"))));

  assert.equal(await expire(), true, "the expiry did not find the player at the table");
  assert.equal(released.mock.callCount(), 0, "a failed presence read released a player sitting on this instance");
});
