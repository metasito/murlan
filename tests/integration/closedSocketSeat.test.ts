// tests/integration/closedSocketSeat.test.ts — a seat granted to a socket that closed while the
// grant waited on the store is held under the same grace a dropped seat is, and then released.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { connectAs, eventually, reconnectWith } from "../helpers/client.ts";
import { hasDatabase, skipMessage, startTestServer, type TestServer } from "../helpers/testServer.ts";
import { uniqueUsername } from "../helpers/uniqueUsername.ts";
import { holdRowLock } from "../helpers/userLock.ts";
import { setUpRoom, startGame, type Client } from "../helpers/table.ts";
import { restartUnder, seatedUsers } from "../helpers/liveGame.ts";
import { roomWritesLanded } from "../../server/game/roomWriteChain.ts";
import { socketRoomMap } from "../../server/game/gameRoom.ts";
import { roomStore } from "../../server/store/roomStore.ts";

const GRACE_MS = "700";
const env = { MURLAN_LOBBY_GRACE_MS: GRACE_MS, MURLAN_DISCONNECT_GRACE_MS: GRACE_MS };

describe("a socket that closes while its seat is being granted", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  const clients: Client[] = [];
  const saved = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));

  before(async () => {
    Object.assign(process.env, env);
    server = await startTestServer();
  });
  after(async () => {
    for (const c of clients) c.socket.close();
    await server?.stop();
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  const connect = async (n: number) => {
    const made: Client[] = [];
    for (let i = 0; i < n; i++) made.push(await connectAs(server, uniqueUsername("cs_")));
    clients.push(...made);
    return made;
  };
  const seated = async (roomId: string) => (await roomStore.getRoomPlayers(roomId)).map((p) => p.userId);

  /** Closes the socket and waits until the server has run its disconnect. */
  async function closed(socket: Client["socket"]) {
    const id = socket.id!;
    socket.close();
    await eventually(async () => !server.io.sockets.sockets.has(id), "the server to see the socket close");
  }

  test("in a waiting room, frees the seat once the lobby grace runs out", async () => {
    const [host, late] = (await connect(2)) as [Client, Client];
    const room = await setUpRoom([host], 3);
    const lateId = late.socket.id!;
    const lock = await holdRowLock("SELECT id FROM rooms WHERE id = $1 FOR UPDATE", [room.roomId]);
    try {
      late.socket.emit("room:join", { code: room.code });
      await lock.waitForBlocked(1);
      await closed(late.socket);
    } finally {
      await lock.release();
    }
    await eventually(async () => (await seated(room.roomId)).includes(late.user.id), "the claim to land");
    await eventually(async () => !(await seated(room.roomId)).includes(late.user.id), "the ghost seat to be released");
    assert.equal(socketRoomMap.has(lateId), false, "a closed socket is still mapped to a room");
  });

  test("at a live table, hands the seat to a bot once the disconnect grace runs out", async () => {
    const [a, b, c] = (await connect(3)) as [Client, Client, Client];
    const room = await setUpRoom([a, b, c], 3);
    await startGame([a, b, c]);
    await roomWritesLanded(room.roomId);
    restartUnder(room.roomId);
    await closed(b.socket);
    const back = await reconnectWith(server, b.cookie);
    const lock = await holdRowLock("SELECT room_id FROM active_games WHERE room_id = $1 FOR UPDATE", [room.roomId]);
    try {
      back.emit("game:rejoin", { roomId: room.roomId });
      await lock.waitForBlocked(1);
      await closed(back);
    } finally {
      await lock.release();
    }
    await eventually(async () => seatedUsers(room.roomId) !== null, "the table to be restored");
    await eventually(
      async () => !Object.values(seatedUsers(room.roomId) ?? {}).includes(b.user.id),
      "the seat to go to a bot"
    );
  });
});
