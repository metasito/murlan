// tests/integration/quickmatchAutoStart.test.ts — who starts a matchmade table
// (docs/product/GAME-RULES.md § Decisions). Strangers quick-match matched together never agreed
// that one of them would host, so the table deals itself once it is full; a
// room someone opened with "create room" still waits for that someone.
//
// Asserted from what a second client observes, not from the register that
// produced it: `rooms.auto_start` has to survive the process being replaced.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";
import { connectAs, intent, leaveRooms, nothingArrives, type TestSocket, waitFor, waitForWhere } from "../helpers/client.ts";
import { uniqueUsername } from "../e2e/helpers/uniqueUsername.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { friendStore } from "../../server/store/friendStore.ts";
import { installClock } from "../../server/http/clock.ts";
import { autoStartDelayMs, clear, pending } from "../../server/game/gameTimers.ts";
import { fakeClock } from "../helpers/fakeClock.ts";

describe("a matchmade table deals itself", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  const sockets: TestSocket[] = [];

  before(async () => {
    process.env.MURLAN_AUTOSTART_DELAY_MS = "150";
    process.env.MURLAN_QUICK_MATCH_MERGE_MS = "100";
    server = await startTestServer();
  });
  after(async () => {
    delete process.env.MURLAN_AUTOSTART_DELAY_MS;
    delete process.env.MURLAN_QUICK_MATCH_MERGE_MS;
    await leaveRooms(sockets);
    for (const s of sockets) s.close();
    await server.stop();
  });

  async function player(tag: string) {
    const client = await connectAs(server, uniqueUsername(`as_${tag}`));
    sockets.push(client.socket);
    return client;
  }

  test("once quick-match fills it, with nobody asked to host", async () => {
    const first = await player("qm_first");
    const made = waitFor(first.socket, "room:state");
    first.socket.emit("room:quickmatch", { maxPlayers: 2, gameMode: "free_for_all" });
    assert.equal((await made).autoStart, true, "the player who opened the table is not told it deals itself");

    const second = await player("qm_second");
    const dealt = waitFor(first.socket, "game:started");
    const joined = waitFor(second.socket, "room:state");
    second.socket.emit("room:quickmatch", { maxPlayers: 2, gameMode: "free_for_all" });
    assert.equal((await joined).autoStart, true, "the player seated at it is not told either");

    await dealt;
  });

  test("players pressing at the same moment meet in one room, whatever their number", async () => {
    for (const maxPlayers of [2, 2, 2, 2, 4]) {
      const everyone = await Promise.all(Array.from({ length: maxPlayers }, (_, i) => player(`same_${i}`)));
      const opened = new Set<string>();
      const full = everyone.map(({ socket }) =>
        waitForWhere(socket, "room:state", (state) => {
          opened.add(state.roomId);
          return state.players.length === maxPlayers;
        })
      );
      for (const { socket } of everyone) socket.emit("room:quickmatch", { maxPlayers, gameMode: "free_for_all" });
      await Promise.all(full);
      assert.equal(opened.size, 1, `${maxPlayers} players pressing together opened ${opened.size} rooms`);
      await leaveRooms(everyone.map((p) => p.socket));
    }
  });

  async function quick(who: { socket: TestSocket }) {
    const seated = waitFor(who.socket, "room:state");
    who.socket.emit("room:quickmatch", { maxPlayers: 2, gameMode: "free_for_all" });
    return seated;
  }

  /** Two waiting rooms of one player each: the first was full when the second opened. */
  async function twoLoneRooms(tag: string) {
    const [first, leaver, last] = [await player(`${tag}_a`), await player(`${tag}_b`), await player(`${tag}_c`)];
    const older = await quick(first);
    assert.equal((await quick(leaver)).roomId, older.roomId);
    const newer = await quick(last);
    assert.notEqual(newer.roomId, older.roomId, "the full room took a third player");
    return { first, leaver, last, older, newer };
  }

  test("two rooms left with one player each become one, and it is dealt", async () => {
    const { first, leaver, last, older, newer } = await twoLoneRooms("lone");
    const moved = waitForWhere(last.socket, "room:state", (state) => state.roomId === older.roomId);
    const dealt = [first, last].map((p) => waitFor(p.socket, "game:started"));
    await intent(leaver.socket, "room:leave", { roomId: older.roomId });
    assert.deepEqual((await moved).players.map((p) => p.userId).sort(), [first.user.id, last.user.id].sort());
    await Promise.all(dealt);
    assert.equal((await roomStore.getRoomById(newer.roomId))?.status, "finished", "the room left behind still waits for players");
  });

  test("a leave or a rejoin that still names the room left behind reaches the seat it moved to", async () => {
    const [first, second, last] = [await player("stale_a"), await player("stale_b"), await player("stale_c")];
    const want = { gameMode: "free_for_all", maxPlayers: 3 } as const;
    const older = await roomStore.openQuickMatch(first.user.id, want, new Set());
    assert.ok(older.ok);
    const middle = await roomStore.openQuickMatch(second.user.id, want, new Set([older.room.id]));
    assert.ok(middle.ok);
    const newer = await roomStore.openQuickMatch(last.user.id, want, new Set([older.room.id, middle.room.id]));
    assert.ok(newer.ok);
    // Moved twice before the device hears of either.
    const move = (to: string, from: string) => roomStore.claimRoomSeat(to, last.user.id, 0, { matchmaking: true, from });
    assert.ok((await move(middle.room.id, newer.room.id)).ok);
    assert.ok((await move(older.room.id, middle.room.id)).ok);

    const back = waitForWhere(last.socket, "room:state", (state) => state.roomId === older.room.id);
    assert.deepEqual(await intent(last.socket, "room:rejoin", { code: newer.room.code }), { ok: true });
    await back;
    await intent(last.socket, "room:leave", { roomId: newer.room.id });
    assert.deepEqual((await roomStore.getRoomPlayers(older.room.id)).map((p) => p.userId), [first.user.id]);
    await roomStore.releaseSeat(older.room.id, first.user.id);
    await roomStore.releaseSeat(middle.room.id, second.user.id);
  });

  test("but not when one player has blocked the other", async () => {
    const { leaver, last, older, first } = await twoLoneRooms("lone_blocked");
    await friendStore.block(first.user.id, last.user.id);
    const quiet = nothingArrives(last.socket, "room:state", { why: "a player was moved to the table of one who blocked them" });
    await intent(leaver.socket, "room:leave", { roomId: older.roomId });
    await quiet;
    await leaveRooms([first.socket, last.socket]);
  });

  test("and a room that filled meanwhile gives nobody up", async () => {
    // Seated through the store alone, so no timer and no pass of the server's touches them.
    const [first, last, joined] = [await player("filled_a"), await player("filled_b"), await player("filled_c")];
    const want = { gameMode: "free_for_all", maxPlayers: 2 } as const;
    const older = await roomStore.openQuickMatch(first.user.id, want, new Set());
    assert.ok(older.ok);
    assert.deepEqual(await roomStore.openQuickMatch(last.user.id, want, new Set()), { ok: false, reason: "room_waiting" });
    const newer = await roomStore.openQuickMatch(last.user.id, want, new Set([older.room.id]));
    assert.ok(newer.ok);
    const byMatch = { matchmaking: true };
    assert.ok((await roomStore.claimRoomSeat(newer.room.id, joined.user.id, 0, byMatch)).ok);
    const move = () => roomStore.claimRoomSeat(older.room.id, last.user.id, 0, { ...byMatch, from: newer.room.id });
    assert.deepEqual(await move(), { ok: false, reason: "stays" });
    await roomStore.releaseSeat(newer.room.id, joined.user.id);
    assert.equal((await move()).ok, true, "the refusal above was for something else");
  });

  test("and still does when the process that was counting down is gone", async () => {
    const clock = fakeClock(Date.now());
    const restore = installClock(clock);
    try {
      const first = await player("rs_first");
      const made = waitFor(first.socket, "room:state");
      first.socket.emit("room:quickmatch", { maxPlayers: 2, gameMode: "free_for_all" });
      const { roomId, code } = await made;
      const second = await player("rs_second");
      assert.deepEqual(await intent(second.socket, "room:join", { code }), { ok: true });
      assert.ok(clear("autoStart", roomId), "the full table never armed its start");

      assert.deepEqual(await intent(first.socket, "room:rejoin", { code }), { ok: true });
      assert.ok(pending("autoStart", roomId), "a player back at the full table did not arm its start again");
      const dealt = waitFor(second.socket, "game:started");
      clock.advance(autoStartDelayMs());
      await dealt;
    } finally {
      restore();
    }
  });

  test("but a room opened with create room still waits for its host", async () => {
    const host = await player("cr_host");
    const made = waitFor(host.socket, "room:state");
    host.socket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 2 });
    const room = await made;
    assert.equal(room.autoStart, false);

    const guest = await player("cr_guest");
    // Server time from the room filling, so an auto-start it armed fires on the advance below.
    const clock = fakeClock(Date.now());
    const restore = installClock(clock);
    try {
      const seated = waitFor(host.socket, "room:state");
      guest.socket.emit("room:join", { code: room.code });
      const full = await seated;
      assert.equal(full.players.length, 2, "the guest must be seated for the room to be full");

      const quiet = nothingArrives(host.socket, "game:started", {
        why: "a room its host opened dealt itself — room:start is the host's to send",
      });
      clock.advance(autoStartDelayMs() * 10);
      await quiet;
    } finally {
      restore();
    }
  });
});
