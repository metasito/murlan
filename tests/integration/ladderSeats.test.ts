// How each seat of a quick match was taken decides whether the match counts for the ladder, and every
// player is told so before the deal and at it (docs/product/GAME-RULES.md § Decisions, "What counts for the ranking").
import { test, before, after, beforeEach, afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import { hasDatabase, skipMessage, startTestServer, type TestServer } from "../helpers/testServer.ts";
import { intent, leaveRooms, waitFor, waitForWhere } from "../helpers/client.ts";
import { befriend } from "../helpers/friends.ts";
import { makeClients, setUpRoom, type Client } from "../helpers/table.ts";
import { playRoundOut } from "../helpers/gameDriver.ts";
import type { RoundOverPayload, WireRoomState } from "../../shared/protocol.ts";

describe("who a quick match counts for", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  // Taken in turn, a test each: one account playing every round here meets the action rate limit.
  const trios: Client[][] = [];
  let everyone: Client[];
  let next = 0;
  before(async () => {
    // The same players leave one match and look for the next.
    process.env.MURLAN_LEAVE_WAIT_MS = "1";
    server = await startTestServer();
    for (const i of [1, 2, 3]) trios.push(await makeClients(server, [`seats_ana${i}`, `seats_ben${i}`, `seats_cel${i}`]));
  });
  beforeEach(() => {
    everyone = trios[next++ % trios.length]!;
  });
  afterEach(() => leaveRooms(everyone.map((c) => c.socket)));
  after(async () => {
    for (const c of trios.flat()) c.socket.close();
    await server.stop();
  });

  const quick = (maxPlayers: number) => ({ gameMode: "free_for_all" as const, maxPlayers });

  async function told(who: Client, act: () => Promise<unknown>, players: number): Promise<WireRoomState> {
    const state = waitForWhere(who.socket, "room:state", (room) => room.players.length === players);
    await act();
    return state;
  }

  async function ok(who: Client, ...ask: Parameters<typeof intent> extends [unknown, ...infer Rest] ? Rest : never) {
    assert.deepEqual(await intent(who.socket, ...ask), { ok: true });
  }

  async function unfriend(a: Client, b: Client) {
    const res = await fetch(`${server.url}/api/friends/${b.user.id}`, { method: "DELETE", headers: { cookie: a.cookie } });
    assert.equal(res.status, 200, await res.text());
  }

  /** Deals the table a match of one round and plays it: what each seat was told at the deal, and whose rating it moved. */
  async function played(seated: Client[]) {
    const dealt = seated.map((c) => waitFor(c.socket, "game:match_state"));
    const over = (await playRoundOut(seated.map((c) => c.socket), () => seated[0]!.socket.emit("room:start", { matchLength: "single" }))) as RoundOverPayload;
    return { dealt: (await Promise.all(dealt)).map((m) => m.rankedFor), rated: Object.keys(over.ratingsAfter).sort() };
  }

  /** Every seat is told the same in the lobby and at the deal, and the ratings moved are the ones named. */
  async function assertCounts(lobby: (string[] | undefined)[], seated: Client[], expected: Client[]) {
    const ids = expected.map((c) => c.user.id).sort();
    const sorted = (all: (string[] | undefined)[]) => all.map((one) => one && [...one].sort());
    assert.deepEqual(sorted(lobby), lobby.map(() => ids), "in the lobby");
    const { dealt, rated } = await played(seated);
    assert.deepEqual(sorted(dealt), seated.map(() => ids), "at the deal");
    assert.deepEqual(rated, ids, "on the ladder");
  }

  test("matchmaking filled it: everyone, the opener already while alone", async () => {
    const [ana, ben] = everyone as [Client, Client, Client];
    const alone = await told(ana, () => ok(ana, "room:quickmatch", quick(2)), 1);
    assert.deepEqual(alone.rankedFor, [ana.user.id]);
    const guest = waitForWhere(ben.socket, "room:state", (room) => room.players.length === 2);
    const host = await told(ana, () => ok(ben, "room:quickmatch", quick(2)), 2);
    await assertCounts([host.rankedFor, (await guest).rankedFor], [ana, ben], [ana, ben]);
  });

  test("matchmaking brought somebody two friends: the friends of theirs, who are strangers, and not them", async () => {
    const [ana, ben, cel] = everyone as [Client, Client, Client];
    await befriend(server, ana, ben);
    await befriend(server, ana, cel);
    try {
      const full = await setUpRoom([ana, ben, cel], 3, "free_for_all", "room:quickmatch");
      await assertCounts([full.rankedFor], [ana, ben, cel], [ben, cel]);
    } finally {
      await unfriend(ana, ben);
      await unfriend(ana, cel);
    }
  });

  const letIn: [string, (ana: Client, ben: Client, code: string) => Promise<void>][] = [
    ["a player joined by code", (_ana, ben, code) => ok(ben, "room:join", { code })],
    [
      "a friend accepted an invite, and is a friend no more",
      async (ana, ben, code) => {
        await befriend(server, ana, ben);
        const invited = waitFor(ben.socket, "friend:invite");
        ana.socket.emit("friend:invite", { friendUserId: ben.user.id, roomCode: code });
        await ok(ben, "room:join", { code: (await invited).roomCode });
        await unfriend(ana, ben);
      },
    ],
  ];
  for (const [name, join] of letIn) {
    test(`${name}: nobody`, async () => {
      const [ana, ben] = everyone as [Client, Client, Client];
      const { code } = await told(ana, () => ok(ana, "room:quickmatch", quick(2)), 1);
      const guest = waitForWhere(ben.socket, "room:state", (room) => room.players.length === 2);
      const host = await told(ana, () => join(ana, ben, code), 2);
      assert.equal(host.code, code);
      await assertCounts([host.rankedFor, (await guest).rankedFor], [ana, ben], []);
    });
  }

  test("a player with an old invite to it was matched there by chance: everyone", async () => {
    const [ana, ben] = everyone as [Client, Client, Client];
    await befriend(server, ana, ben);
    const { code } = await told(ana, () => ok(ana, "room:quickmatch", quick(2)), 1);
    const invited = waitFor(ben.socket, "friend:invite");
    ana.socket.emit("friend:invite", { friendUserId: ben.user.id, roomCode: code });
    await invited;
    // The friendship's own row, so the invite outlives it.
    await server.query("DELETE FROM friends WHERE user_id = ANY($1)", [[ana.user.id, ben.user.id]]);
    const full = await told(ana, () => ok(ben, "room:quickmatch", quick(2)), 2);
    assert.equal(full.code, code);
    await assertCounts([full.rankedFor], [ana, ben], [ana, ben]);
  });

  test("its host cannot hide it until a chosen partner is ready", async () => {
    const [ana, ben] = everyone as [Client, Client, Client];
    const { code } = await told(ana, () => ok(ana, "room:quickmatch", quick(2)), 1);
    const hidden = await intent(ana.socket, "room:setVisibility", { visibility: "private" });
    assert.deepEqual([hidden.ok, !hidden.ok && hidden.code], [false, "NOT_HOST"]);
    const full = await told(ana, () => ok(ben, "room:quickmatch", quick(2)), 2);
    assert.equal(full.code, code, "the next player to be matched still lands there");
  });

  test("a player who joined by code left before a matched one came: nobody", async () => {
    const [ana, ben, cel] = everyone as [Client, Client, Client];
    const { code } = await told(ana, () => ok(ana, "room:quickmatch", quick(2)), 1);
    await told(ana, () => ok(ben, "room:join", { code }), 2);
    const left = await told(ana, () => ok(ben, "room:leave"), 1);
    assert.deepEqual(left.rankedFor, []);
    const guest = waitForWhere(cel.socket, "room:state", (room) => room.players.length === 2);
    const host = await told(ana, () => ok(cel, "room:quickmatch", quick(2)), 2);
    assert.equal(host.code, code);
    await assertCounts([host.rankedFor, (await guest).rankedFor], [ana, cel], []);
  });

  test("a matched player whose connection dropped and came back: still everyone", async () => {
    const [ana, ben] = everyone as [Client, Client, Client];
    const { code } = await setUpRoom([ana, ben], 2, "free_for_all", "room:quickmatch");
    const back = await told(ana, () => ok(ben, "room:rejoin", { code }), 2);
    const again = await intent(ben.socket, "room:join", { code });
    assert.equal(again.ok, false, "a seat already held is not taken twice");
    await assertCounts([back.rankedFor], [ana, ben], [ana, ben]);
  });

  test("a room a player opened to anybody: nobody", async () => {
    const [ana, ben] = everyone as [Client, Client, Client];
    await told(ana, () => ok(ana, "room:create", quick(2)), 1);
    await ok(ana, "room:setVisibility", { visibility: "public" });
    const host = await told(ana, () => ok(ben, "room:quickmatch", quick(2)), 2);
    assert.equal(host.autoStart, false);
    await assertCounts([host.rankedFor], [ana, ben], []);
  });
});
