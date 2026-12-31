// tests/integration/crashedLobbySeat.test.ts — a waiting-room seat held through an instance that is
// killed outright: no disconnect handler runs there, so the peer whose sweep clears the dead
// instance's presence entries holds the seat under the lobby grace, and releases it unless the
// player comes back.
//
// A is this process's server, the room's host sits there and its beat is the sweep; B is a spawned
// server the guest sits through, then SIGKILLed.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { DEADLINE_SCALE, eventually, reconnectWith, register, connectAs, waitFor, waitForWhere, type TestSocket } from "../helpers/client.ts";
import { hasDatabase, skipMessage, startTestServer, type TestServer } from "../helpers/testServer.ts";
import { boot, stopInstance, type Instance } from "../helpers/instance.ts";
import { uniqueUsername } from "../e2e/helpers/uniqueUsername.ts";
import { INSTANCE_TTL_MS, HEARTBEAT_MS } from "../../server/store/presence.ts";
import { lobbyGraceMs, pending, seatKey } from "../../server/game/gameTimers.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import type { WireRoomState } from "../../shared/protocol.ts";

/** Real time, so long enough for the keep case's reconnect and rejoin on a slow runner. */
const LOBBY_GRACE_MS = 4_000 * DEADLINE_SCALE;
/** B's liveness lapsing after the kill, and A's next beat sweeping it. */
const SWEPT_WITHIN_MS = INSTANCE_TTL_MS + 2 * HEARTBEAT_MS + 5_000;

const env = {
  MURLAN_LOBBY_GRACE_MS: String(LOBBY_GRACE_MS),
  // Signs the guest's cookie on B so it still opens a socket on A.
  SESSION_COOKIE_SECRET: "cross-instance-cookie-secret",
  SOCKET_TICKET_SECRET: "cross-instance-ticket-secret",
  RATE_LIMIT_SECRET: "cross-instance-rate-limit-secret",
};

describe("a waiting-room seat held on an instance killed outright", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let peer: TestServer;
  const killed: Instance[] = [];
  const sockets: TestSocket[] = [];
  const saved = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));

  before(async () => {
    Object.assign(process.env, env);
    peer = await startTestServer();
  });

  after(async () => {
    for (const s of sockets) s.close();
    for (const i of killed) i.child.kill("SIGKILL");
    await peer?.stop().catch(() => {});
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  const seated = async (roomId: string) => (await roomStore.getRoomPlayers(roomId)).map((p) => p.userId);

  /** A host on A and a guest through B in one waiting room; B is then killed and A's sweep arms the guest's grace. */
  async function guestOnKilledInstance(tag: string) {
    const b = await boot(process.env.DATABASE_URL!, env);
    killed.push(b);
    const onB = { url: `http://127.0.0.1:${b.port}` } as TestServer;
    const host = await connectAs(peer, uniqueUsername(`cl${tag}h`));
    sockets.push(host.socket);
    const guest = await register(onB, uniqueUsername(`cl${tag}g`));
    const guestOnB = await reconnectWith(onB, guest.cookie);
    sockets.push(guestOnB);

    const created = waitFor(host.socket, "room:state");
    host.socket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 4 });
    const room: WireRoomState = await created;
    const joined = waitForWhere(host.socket, "room:state", (s) => s.players.length === 2);
    guestOnB.emit("room:join", { code: room.code });
    await joined;
    await eventually(
      async () => (await peer.rt.presence.isAtTable(guest.user.id, room.roomId)) === true,
      "the guest's seat on B to reach the presence store",
      10_000
    );

    await stopInstance(b.child);
    await eventually(
      () => pending("lobbyGrace", seatKey(room.roomId, guest.user.id)),
      "A's sweep of B to hold the guest's seat under the lobby grace",
      SWEPT_WITHIN_MS
    );
    assert.ok((await seated(room.roomId)).includes(guest.user.id), "the seat went before its grace ran out");
    return { room, host, guest };
  }

  test("is released once the lobby grace runs out", { timeout: 180_000 }, async () => {
    const { room, host, guest } = await guestOnKilledInstance("r");
    await eventually(
      async () => !(await seated(room.roomId)).includes(guest.user.id),
      "the guest's seat to be released after the lobby grace",
      lobbyGraceMs() + 5_000
    );
    assert.deepEqual(await seated(room.roomId), [host.user.id]);
  });

  test("is kept by a player who comes back within the grace", { timeout: 180_000 }, async () => {
    const { room, guest } = await guestOnKilledInstance("k");
    const back = await reconnectWith(peer, guest.cookie);
    sockets.push(back);
    const rejoined = waitFor(back, "room:state");
    back.emit("room:rejoin", { code: room.code });
    await rejoined;

    assert.equal(pending("lobbyGrace", seatKey(room.roomId, guest.user.id)), false, "the rejoin left the sweep's grace to run out");
    assert.ok((await seated(room.roomId)).includes(guest.user.id), "a player back inside the grace lost the seat");
  });
});
