// tests/integration/leaveWait.test.ts — the wait after leaving (docs/product/GAME-DECISIONS.md): only
// a leave that ends a match for somebody else keeps a player out of quick match.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { eventually, intent, leaveRooms, reconnectWith } from "../helpers/client.ts";
import { makeClients, setUpRoom, startGame } from "../helpers/table.ts";
import { hasActiveGame } from "../helpers/liveGame.ts";

const QUICK = { maxPlayers: 4, gameMode: "free_for_all" } as const;

describe("the wait after leaving a match", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    process.env.MURLAN_DISCONNECT_GRACE_MS = "100";
    server = await startTestServer();
  });
  after(async () => {
    delete process.env.MURLAN_DISCONNECT_GRACE_MS;
    await server.stop();
  });

  const quick = (socket: Parameters<typeof intent>[0]) => intent(socket, "room:quickmatch", QUICK);

  test("leaving others behind costs it, and quick match says so; a friends' room stays open", async () => {
    const [leaver, stayer] = await makeClients(server, ["wait_leaver", "wait_stayer"]);
    const { roomId } = await setUpRoom([leaver!, stayer!], 2);
    await startGame([leaver!, stayer!]);
    await intent(leaver!.socket, "room:leave", {});
    await eventually(() => !hasActiveGame(roomId), "the match ended");

    assert.equal((await quick(leaver!.socket)).code, "LEFT_MATCH_WAIT");
    assert.deepEqual(await intent(leaver!.socket, "room:create", QUICK), { ok: true });
    await leaveRooms([stayer!.socket]);
    assert.deepEqual(await quick(stayer!.socket), { ok: true }, "the player left behind waits too");
    await leaveRooms([leaver!.socket, stayer!.socket]);
  });

  test("a lost connection costs nothing, however it ends", async () => {
    const [lost, stayer] = await makeClients(server, ["wait_lost", "wait_other"]);
    const { roomId } = await setUpRoom([lost!, stayer!], 2);
    await startGame([lost!, stayer!]);
    lost!.socket.disconnect();
    await eventually(() => !hasActiveGame(roomId), "the match ended without them");

    const back = await reconnectWith(server, lost!.cookie);
    assert.deepEqual(await quick(back), { ok: true });
    await leaveRooms([back, stayer!.socket]);
  });

  test("a crash that gives the table up costs nothing", async () => {
    const [crashed, stayer] = await makeClients(server, ["wait_crashed", "wait_stays"]);
    const { roomId } = await setUpRoom([crashed!, stayer!], 2);
    await startGame([crashed!, stayer!]);
    await intent(crashed!.socket, "room:leave", { crashed: true });
    await eventually(() => !hasActiveGame(roomId), "the match ended");
    assert.deepEqual(await quick(crashed!.socket), { ok: true });
    await leaveRooms([crashed!.socket, stayer!.socket]);
  });
});
