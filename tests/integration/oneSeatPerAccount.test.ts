// tests/integration/oneSeatPerAccount.test.ts — an account holds at most one seat: taking one gives
// up a waiting one elsewhere as a leave does, and is refused while a match elsewhere still runs.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { connectAs, eventually, intent, nothingArrives, reconnectWith, waitFor, waitForWhere } from "../helpers/client.ts";
import { hasDatabase, skipMessage, startTestServer, type TestServer } from "../helpers/testServer.ts";
import { scraped } from "../helpers/scrape.ts";
import { uniqueUsername } from "../e2e/helpers/uniqueUsername.ts";
import { holdRowLock, whileUserLocked } from "../helpers/userLock.ts";
import { setUpRoom, startGame, type Client } from "../helpers/table.ts";
import { restartUnder, seatedUsers } from "../helpers/liveGame.ts";
import { roomWritesLanded } from "../../server/game/roomWriteChain.ts";
import { deleteUser } from "../../server/http/deleteAccount.ts";
import { roomStore } from "../../server/store/roomStore.ts";

const TABLE = { gameMode: "free_for_all", maxPlayers: 3 } as const;

process.env.MURLAN_DISCONNECT_GRACE_MS = "700";

describe("one account, one seat", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  let pool: Client[];

  before(async () => {
    server = await startTestServer();
    pool = [];
    for (let i = 0; i < 7; i++) pool.push(await connectAs(server, uniqueUsername("os_")));
  });
  after(async () => {
    for (const c of pool ?? []) c.socket.close();
    await server?.stop();
  });

  const seated = async (roomId: string) => (await roomStore.getRoomPlayers(roomId)).map((p) => p.userId);
  const seatsOf = async (userId: string) =>
    (await server.query<{ room_id: string }>("SELECT room_id FROM room_players WHERE user_id = $1", [userId])).map((r) => r.room_id);
  /** Every test starts from accounts seated nowhere, in turns: `room:create` is rate limited per account. */
  const fresh = async () => {
    for (const { user } of pool) await server.query("DELETE FROM room_players WHERE user_id = $1", [user.id]);
    pool.push(...pool.splice(0, 2));
    return pool as [Client, Client, Client, Client, Client];
  };
  /** `gone` loses its link for longer than the grace, a bot takes the seat, and the link is back. */
  const outstayGrace = async (gone: Client, peer: Client) => {
    const vacated = waitFor(peer.socket, "game:seat_bot_takeover");
    gone.socket.close();
    await vacated;
    gone.socket = await reconnectWith(server, gone.cookie);
  };

  test("taking a seat gives up a waiting one: the host is handed over, that room told, its traffic stopped", async () => {
    const [mover, stays, host] = await fresh();
    const first = await setUpRoom([mover, stays], 3);
    const second = await setUpRoom([host], 3);
    const told = waitForWhere(stays.socket, "room:state", (s) => s.players.length === 1);
    const landed = waitForWhere(mover.socket, "room:state", (s) => s.roomId === second.roomId);
    assert.equal((await intent(mover.socket, "room:join", { code: second.code })).ok, true);
    await landed;
    const left = await told;
    assert.equal(left.hostUserId, stays.user.id);
    assert.deepEqual(await seated(first.roomId), [stays.user.id]);
    assert.deepEqual(await seatsOf(mover.user.id), [second.roomId]);

    const quiet = nothingArrives(mover.socket, "room:state", { why: "it left that room" });
    await intent(stays.socket, "room:setVisibility", { visibility: "public" });
    await quiet;
  });

  test("a room left empty by it is finished", async () => {
    const [mover, host] = await fresh();
    const first = await setUpRoom([mover], 3);
    const second = await setUpRoom([host], 3);
    await intent(mover.socket, "room:join", { code: second.code });
    assert.equal((await roomStore.getRoomById(first.roomId))?.status, "finished");
  });

  test("a refused claim costs the seat already held nothing", async () => {
    const [mover, a, b] = await fresh();
    const first = await setUpRoom([mover], 3);
    const full = await setUpRoom([a, b], 2);
    const answer = await intent(mover.socket, "room:join", { code: full.code });
    assert.equal(answer.ok, false);
    assert.deepEqual(await seatsOf(mover.user.id), [first.roomId]);
    assert.equal((await roomStore.getRoomById(first.roomId))?.status, "waiting");
  });

  test("claims of one account racing each other leave it one seat", async () => {
    const [racer, a, b] = await fresh();
    const one = await setUpRoom([a], 3);
    const two = await setUpRoom([b], 3);
    const answers = await whileUserLocked<{ ok: boolean }>([racer.user.id], () => [
      roomStore.claimRoomSeat(one.roomId, racer.user.id, 0),
      roomStore.claimRoomSeat(two.roomId, racer.user.id, 0),
      roomStore.createRoom(racer.user.id, TABLE),
    ]);
    assert.deepEqual(answers.map((r) => r.ok), [true, true, true]);
    assert.equal((await seatsOf(racer.user.id)).length, 1);
  });

  test("two accounts crossing between the same rooms both land", async () => {
    const [a, b, hostA, hostB] = await fresh();
    const one = await setUpRoom([hostA, a], 3);
    const two = await setUpRoom([hostB, b], 3);
    const answers = await whileUserLocked<{ ok: boolean }>([a.user.id, b.user.id], () => [
      roomStore.claimRoomSeat(two.roomId, a.user.id, 0),
      roomStore.claimRoomSeat(one.roomId, b.user.id, 0),
    ]);
    assert.deepEqual(answers.map((r) => r.ok), [true, true]);
    assert.deepEqual(await seatsOf(a.user.id), [two.roomId]);
    assert.deepEqual(await seatsOf(b.user.id), [one.roomId]);
  });

  test("a seat in a running match refuses every way to another, during a round and between rounds, until it is left", async () => {
    const [player, x, y, host] = await fresh();
    const live = await setUpRoom([player, x, y], 3);
    await startGame([player, x, y]);
    await roomWritesLanded(live.roomId);
    const other = await setUpRoom([host], 3);
    await server.query("UPDATE rooms SET visibility = 'public' WHERE id = $1", [other.roomId]);

    for (const [event, body] of [
      ["room:create", TABLE],
      ["room:join", { code: other.code }],
      ["room:quickmatch", TABLE],
      ["room:spectate", { code: other.code }],
    ] as const) {
      const told = waitFor(player.socket, "room:error");
      const answer = await intent(player.socket, event, body as never);
      assert.deepEqual([answer.ok, "code" in answer && answer.code], [false, "SEATED_ELSEWHERE"], event);
      const { code, params } = await told;
      assert.deepEqual({ code, params }, { code: "SEATED_ELSEWHERE", params: { roomId: live.roomId, roomCode: live.code } });
    }

    await server.query("UPDATE rooms SET status = 'finished' WHERE id = $1", [live.roomId]);
    for (const claim of [
      await roomStore.createRoom(player.user.id, TABLE),
      await roomStore.claimRoomSeat(other.roomId, player.user.id, 0),
    ]) {
      assert.deepEqual([claim.ok, "reason" in claim && claim.reason], [false, "seated_live"], "between rounds");
    }
    assert.deepEqual(await seatsOf(player.user.id), [live.roomId]);
    assert.ok(Object.values(seatedUsers(live.roomId) ?? {}).includes(player.user.id), "the live seat was given up");

    assert.equal((await intent(player.socket, "room:leave", { roomId: live.roomId })).ok, true);
    assert.equal((await intent(player.socket, "room:join", { code: other.code })).ok, true);
    assert.deepEqual(await seatsOf(player.user.id), [other.roomId]);
    for (const c of [player, x, y]) await intent(c.socket, "room:leave");
  });

  test("a player whose seat a bot has comes back to it by the code, giving up a waiting seat elsewhere, and a stranger does not", async () => {
    const [player, w, x, stranger] = await fresh();
    const room = await setUpRoom([player, w, x], 3);
    await startGame([player, w, x]);
    await outstayGrace(player, w);

    const refused = await intent(stranger.socket, "room:join", { code: room.code });
    assert.deepEqual([refused.ok, refused.code], [false, "GAME_ALREADY_STARTED"]);
    const lobby = await setUpRoom([stranger, player], 3);
    assert.deepEqual(await seatsOf(player.user.id), [lobby.roomId]);
    const dealt = waitForWhere(player.socket, "game:state", (s) => s.roomId === room.roomId && s.viewerSeatIndex !== null);
    const told = waitFor(w.socket, "game:player_reconnected");
    const counted = await scraped("rejoins_total", { code: "OK" });
    assert.equal((await intent(player.socket, "room:join", { code: room.code })).ok, true);
    assert.equal((await scraped("rejoins_total", { code: "OK" })) - counted, 1);
    assert.ok((await dealt).players[(await dealt).viewerSeatIndex!]!.hand.length > 0);
    assert.equal((await told).userId, player.user.id);
    assert.deepEqual(await seatsOf(player.user.id), [room.roomId]);
    for (const c of [player, w, x, stranger]) await intent(c.socket, "room:leave");
  });

  test("a seat vacated in one match is not taken back while another match runs", async () => {
    const [player, w, x, y, z] = await fresh();
    const one = await setUpRoom([player, w, x], 3);
    await startGame([player, w, x]);
    await outstayGrace(player, w);
    const two = await setUpRoom([y, player, z], 3);
    await startGame([y, player, z]);
    await roomWritesLanded(two.roomId);
    const answer = await intent(player.socket, "game:rejoin", { roomId: one.roomId });
    assert.deepEqual([answer.ok, "code" in answer && answer.code], [false, "SEATED_ELSEWHERE"]);
    const refused = waitFor(player.socket, "room:error");
    await intent(player.socket, "room:join", { code: one.code });
    assert.deepEqual((await refused).params, { roomId: two.roomId, roomCode: two.code });
    assert.deepEqual(await seatsOf(player.user.id), [two.roomId]);
    for (const c of [player, w, x, y, z]) await intent(c.socket, "room:leave");
  });

  test("a seat left from a socket the table never saw is given up, once the leave names it", async () => {
    const [player, x] = await fresh();
    const live = await setUpRoom([player, x], 2);
    await startGame([player, x]);
    await roomWritesLanded(live.roomId);
    player.socket.close();
    player.socket = await reconnectWith(server, player.cookie);
    assert.equal((await intent(player.socket, "room:leave", { roomId: live.roomId })).ok, true);
    assert.equal((await intent(player.socket, "room:create", TABLE)).ok, true);
    assert.ok(!(await seatsOf(player.user.id)).includes(live.roomId));
    await intent(x.socket, "room:leave");
  });

  test("a host deleting the account while a guest moves to another room: both land", async () => {
    const [guest, other] = await fresh();
    const host = await connectAs(server, uniqueUsername("os_"));
    try {
      const left = await setUpRoom([host, guest], 3);
      const target = await setUpRoom([other], 3);
      const lock = await holdRowLock("SELECT id FROM rooms WHERE id = $1 FOR UPDATE", [left.roomId]);
      let both: Promise<[{ ok: boolean }, string[]]>;
      try {
        const claim = roomStore.claimRoomSeat(target.roomId, guest.user.id, 0);
        await lock.waitForBlocked(1);
        both = Promise.all([claim, deleteUser(host.user.id)]);
        both.catch(() => undefined);
        await lock.waitForBlocked(2);
      } finally {
        await lock.release();
      }
      assert.equal((await both)[0].ok, true);
      assert.deepEqual(await seatsOf(guest.user.id), [target.roomId]);
      assert.equal(await roomStore.getRoomById(left.roomId), undefined);
    } finally {
      host.socket.close();
    }
  });

  test("a row no table stands behind does not hold the account", async () => {
    const [player, x] = await fresh();
    const stranded = await setUpRoom([player, x], 2);
    await startGame([player, x]);
    await roomWritesLanded(stranded.roomId);
    restartUnder(stranded.roomId);
    await server.query("DELETE FROM active_games WHERE room_id = $1", [stranded.roomId]);
    assert.equal((await intent(player.socket, "room:create", TABLE)).ok, true);
    await eventually(async () => !(await seatsOf(player.user.id)).includes(stranded.roomId), "the stale row to go");
    assert.equal((await seatsOf(player.user.id)).length, 1);
  });
});
