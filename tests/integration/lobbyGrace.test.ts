// tests/integration/lobbyGrace.test.ts — a seat in a waiting lobby survives a blip.
//
// A live game holds a seat open through DISCONNECT_GRACE_MS. A lobby held one
// for no time at all: the room_players row was deleted on the disconnect, so a
// two-second drop while waiting for the room to fill unseated you, and the only
// route back read a per-process Map that a restart or a second instance empties.
//
// The seat row is the evidence. These tests assert what the other players in
// the room see, not the bookkeeping that produces it.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";
import { connectAs, connectSocket, eventually, leaveRooms, reconnectWith, socketTicket, type TestSocket, waitFor, waitForWhere } from "../helpers/client.ts";
import { uniqueUsername } from "../e2e/helpers/uniqueUsername.ts";
import { openedRoomGraceMs, pending, seatKey } from "../../server/game/gameTimers.ts";
import { installClock } from "../../server/http/clock.ts";
import { fakeClock, type FakeClock } from "../helpers/fakeClock.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import type { WireRoomState } from "../../shared/protocol.ts";

/** Runs `body` on server time that moves only when it says so, so no grace expires behind its back. */
async function onServerTime(body: (clock: FakeClock) => Promise<void>): Promise<void> {
  const clock = fakeClock(Date.now());
  const restore = installClock(clock);
  try {
    await body(clock);
  } finally {
    restore();
  }
}

describe("lobby disconnect grace", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  const sockets: TestSocket[] = [];

  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    await leaveRooms(sockets);
    for (const s of sockets) s.close();
    await server.stop();
  });

  async function player(tag: string) {
    const c = await connectAs(server, uniqueUsername(`lg_${tag}`));
    sockets.push(c.socket);
    return c;
  }

  /** The same account back on a second socket, as the client's own retry does. */
  async function reconnect(cookie: string) {
    const socket = await reconnectWith(server, cookie);
    sockets.push(socket);
    return socket;
  }

  /**
   * Resolves once the server has actually seen the socket go. Closing a socket
   * and acting on the next line races the server's own disconnect handler: on a
   * loaded machine the seat is still held when the next event arrives, and the
   * test fails for a reason that has nothing to do with what it asserts.
   */
  async function graceArmed(roomId: string, userId: string) {
    await eventually(
      () => pending("lobbyGrace", seatKey(roomId, userId)),
      "the server to arm a lobby grace for the closed socket"
    );
  }

  /** A two-seat lobby with a host and a guest, both seated. */
  async function lobby(tag: string) {
    const host = await player(`${tag}_host`);
    const guest = await player(`${tag}_guest`);

    const made = waitFor(host.socket, "room:state");
    host.socket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 4 });
    const room = await made;

    const seated = waitFor(host.socket, "room:state");
    guest.socket.emit("room:join", { code: room.code });
    const full = await seated;
    assert.equal(full.players.length, 2, "both players must be seated before the drop");
    return { host, guest, room };
  }

  /** The `room:state` the host is sent once the grace armed by `drop` has run out. */
  async function waitForReleaseOnExpiry(host: TestSocket, drop: () => Promise<void>) {
    let released!: Promise<WireRoomState>;
    await onServerTime(async (clock) => {
      await drop();
      released = waitForWhere(host, "room:state", (state) => state.players.length === 1);
      clock.advance(openedRoomGraceMs());
    });
    return released;
  }

  /** The `room:state` `act` makes the host hear while no server time passes at all. */
  async function onServerTimeAnnounced(host: TestSocket, act: () => void) {
    let heard!: Promise<WireRoomState>;
    await onServerTime(async () => {
      heard = waitFor(host, "room:state");
      act();
      await heard;
    });
    return heard;
  }

  test("a guest whose connection drops keeps their seat, shown away until they are back", async () => {
    const { host, guest, room } = await lobby("blink");
    const awayIn = (state: WireRoomState) => state.players.filter((p) => p.away).map((p) => p.userId);

    await onServerTime(async (clock) => {
      const told = waitForWhere(host.socket, "room:state", (state) => awayIn(state).length > 0);
      guest.socket.close();
      await graceArmed(room.roomId, guest.user.id);
      const held = await told;
      assert.deepEqual(awayIn(held), [guest.user.id]);
      assert.equal(held.players.length, 2, "the seat must survive the disconnect");
      clock.advance(openedRoomGraceMs() - 1);

      const back = waitForWhere(host.socket, "room:state", (state) => awayIn(state).length === 0);
      const second = await reconnect(guest.cookie);
      second.emit("room:rejoin", { code: room.code });
      assert.equal((await back).players.length, 2, "and it must still be the same player's seat");
    });
  });

  test("a device that never saw the room is told of the seat its account holds", async () => {
    const { guest, room } = await lobby("device");

    const socket = await connectSocket(server, { ticket: await socketTicket(server, guest.cookie) });
    sockets.push(socket);
    assert.deepEqual(await waitFor(socket, "seat:held"), { roomId: room.roomId, code: room.code, live: false });
  });

  test("the seat is released once the grace expires, so a blip is not a lease", async () => {
    const { host, guest, room } = await lobby("expire");

    const released = await waitForReleaseOnExpiry(host.socket, async () => {
      guest.socket.close();
      await graceArmed(room.roomId, guest.user.id);
    });

    assert.equal(released.players.length, 1, "the seat must be given back");
    assert.ok(
      !released.players.some((p) => p.userId === guest.user.id),
      "and given back by the player who left"
    );
  });

  test("the host who blinks is still the host when they return", async () => {
    const { host, guest, room } = await lobby("host");

    host.socket.close();
    await graceArmed(room.roomId, host.user.id);
    const room2 = await roomStore.getRoomById(room.roomId);
    assert.equal(
      room2?.hostUserId,
      host.user.id,
      "the room must not change hands over a dropped connection"
    );
    assert.ok(guest.socket.connected, "the guest is a control: they never went anywhere");
  });

  test("a player who reconnects into a different room stops holding the first seat", async () => {
    const { guest, room } = await lobby("moved");

    await onServerTime(async (clock) => {
      guest.socket.close();
      await graceArmed(room.roomId, guest.user.id);
      const second = await reconnect(guest.cookie);
      const elsewhere = waitFor(second, "room:state");
      second.emit("room:create", { gameMode: "free_for_all", maxPlayers: 4 });
      await elsewhere;
      clock.advance(openedRoomGraceMs() * 2);
    });

    await eventually(
      async () => !(await roomStore.getRoomPlayers(room.roomId)).some((s) => s.userId === guest.user.id),
      "being online somewhere else is not being in this room: the seat must be given back"
    );
  });

  test("starting mid-grace does not deal a round to someone who is not there", async () => {
    const { host, guest, room } = await lobby("start");

    guest.socket.close();
    await graceArmed(room.roomId, guest.user.id);
    const dealt = waitFor(host.socket, "game:state");
    host.socket.emit("room:start", { fillWithBots: true });
    const state = await dealt;

    assert.equal(
      state.players.filter((p) => p.type === "human").length,
      1,
      "the absent player must not be seated: nothing in a live game hands their seat to a bot, " +
        "because the disconnect that would have done it already happened in the lobby"
    );
    assert.ok(
      !state.players.some((p) => p.name === guest.user.username),
      "and the seat they held must be a bot, not their name attached to a round nobody plays"
    );
  });

  test("leaving on purpose still gives the seat back at once", async () => {
    const { host, guest } = await lobby("leave");

    // A deliberate leave is not a blip, and is announced with no grace in between.
    const after = await onServerTimeAnnounced(host.socket, () => guest.socket.emit("room:leave"));

    assert.equal(after.players.length, 1, "the seat is free the moment they choose to go");
  });
});
