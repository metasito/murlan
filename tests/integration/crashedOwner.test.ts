// tests/integration/crashedOwner.test.ts — a table whose owner dies plays on at a peer, with
// nobody acting on it and no sweep to wake it.
//
// A is a spawned server that deals the table and is then killed; B is this process's server, where
// every player sits by the time A dies, so nothing A held reaches B as a lost account.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { connectAs, dropped, eventually, reconnectWith, register, waitFor, type TestSocket } from "../helpers/client.ts";
import { hasDatabase, skipMessage, startTestServer, type TestServer } from "../helpers/testServer.ts";
import { boot, stopInstance, type Instance } from "../helpers/instance.ts";
import { uniqueUsername } from "../helpers/uniqueUsername.ts";
import { scraped } from "../helpers/scrape.ts";
import { playRoundOut } from "../helpers/gameDriver.ts";
import { INSTANCE_TTL_MS, HEARTBEAT_MS } from "../../server/store/presence.ts";
import type { WireGameState, WireRoomState } from "../../shared/protocol.ts";
import { CLOCK_CEILING_MS } from "../../shared/clock.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { resumeOrphanedTables } from "../../server/game/tableLifecycle.ts";

const BOT_DELAY_MS = 150;
const AFK_MS = 1_500;
const VOTE_DEADLINE_MS = 1_500;
/** The owner's liveness lapsing, a peer's next beat seeing it, the silent ask to it, and the restore. */
const RESUMED_WITHIN_MS = INSTANCE_TTL_MS + 2 * HEARTBEAT_MS + 5_000;

const env = {
  MURLAN_BOT_MOVE_DELAY_MS: String(BOT_DELAY_MS),
  MURLAN_AFK_TIMEOUT_MS: String(AFK_MS),
  // Off: whatever wakes the table must not be the five-minute sweep.
  MURLAN_SWEEP_INTERVAL_MS: "3600000",
  // The owner signs cookies and tickets with this, so a player moves between the two.
  SESSION_COOKIE_SECRET: "cross-instance-cookie-secret",
  SOCKET_TICKET_SECRET: "cross-instance-ticket-secret",
  RATE_LIMIT_SECRET: "cross-instance-rate-limit-secret",
};

describe("a table whose owner was killed", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let peer: TestServer;
  let observer: pg.Pool;
  const owners: Instance[] = [];
  const sockets: TestSocket[] = [];

  before(async () => {
    Object.assign(process.env, env);
    peer = await startTestServer();
    // The servers' pools sit behind them; this one reads the seats a deadline at the peer releases.
    observer = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  });

  after(async () => {
    for (const s of sockets) s.close();
    for (const o of owners) o.child.kill("SIGKILL");
    await observer?.end().catch(() => {});
    await peer?.stop().catch(() => {});
  });

  /** A four-seat table of two humans and two bots, dealt on a fresh owner A, with both humans then seated through B. */
  async function tableOwnedElsewhere(tag: string, ownerEnv: Record<string, string> = {}) {
    const owner = await boot(process.env.DATABASE_URL!, { ...env, ...ownerEnv });
    owners.push(owner);
    const onA = { url: `http://127.0.0.1:${owner.port}` } as TestServer;
    const host = await register(onA, uniqueUsername(`co${tag}h`));
    const hostOnA = await reconnectWith(onA, host.cookie);
    const guest = await connectAs(peer, uniqueUsername(`co${tag}g`));
    sockets.push(hostOnA, guest.socket);
    const created = waitFor(hostOnA, "room:state");
    hostOnA.emit("room:create", { gameMode: "free_for_all", maxPlayers: 4 });
    const room: WireRoomState = await created;
    const joined = waitFor(hostOnA, "room:state");
    guest.socket.emit("room:join", { code: room.code });
    await joined;
    const dealt = waitFor(guest.socket, "game:state", 15_000);
    hostOnA.emit("room:start", { fillWithBots: true });
    await dealt;
    await eventually(
      async () => (await observer.query("SELECT 1 FROM active_games WHERE room_id = $1", [room.roomId])).rowCount,
      "the deal to be persisted",
      10_000
    );

    const hostLeftA = dropped(hostOnA, 10_000);
    const hostOnB = await reconnectWith(peer, host.cookie);
    sockets.push(hostOnB);
    assert.deepEqual(await hostOnB.timeout(5_000).emitWithAck("game:rejoin", { roomId: room.roomId }), { ok: true });
    assert.ok(await hostLeftA, "the host's socket on the owner was not replaced");
    return { owner, room, host: hostOnB, guest: guest.socket, humans: [host.user.id, guest.user.id] };
  }

  test("plays its bot and AFK turns on at a peer, woken by nothing but the owner being gone", { timeout: 120_000 }, async () => {
    const { owner, guest } = await tableOwnedElsewhere("a");
    const states: { at: number; state: WireGameState }[] = [];
    guest.on("game:state", (state: WireGameState) => states.push({ at: performance.now(), state }));
    await eventually(() => states.some(({ state }) => state.lastMove?.kind === "play" || state.lastMove?.kind === "pass"), "moves to be flowing at the owner", 10_000);
    const takeoversBefore = await scraped("table_takeovers_total");

    await stopInstance(owner.child);
    const killedAt = performance.now();
    const sinceKill = () => states.filter((s) => s.at > killedAt);
    const moved = (type: "bot" | "human") =>
      sinceKill().some(({ state }) => {
        const last = state.lastMove;
        return last !== undefined && last.kind !== "deal" && state.players[last.seat]?.type === type;
      });

    await eventually(() => sinceKill().length > 0, "a move at the table after its owner died", RESUMED_WITHIN_MS);
    const resumedMs = Math.round(sinceKill()[0]!.at - killedAt);
    await eventually(() => moved("bot") && moved("human"), "a bot's turn and an AFK turn to play after the owner died", 3 * AFK_MS + 5_000);
    console.log(`crashed owner: first move ${resumedMs} ms after the kill`);

    assert.equal(await scraped("table_takeovers_total") - takeoversBefore, 1, "the peer did not take the table over exactly once");
  });

  test("stays asleep while its only human was connected to the owner that died with it", { timeout: 60_000 }, async () => {
    const owner = await boot(process.env.DATABASE_URL!, env);
    owners.push(owner);
    const onA = { url: `http://127.0.0.1:${owner.port}` } as TestServer;
    const host = await register(onA, uniqueUsername("cos"));
    const hostOnA = await reconnectWith(onA, host.cookie);
    sockets.push(hostOnA);
    const created = waitFor(hostOnA, "room:state");
    hostOnA.emit("room:create", { gameMode: "free_for_all", maxPlayers: 2 });
    const room: WireRoomState = await created;
    const dealt = waitFor(hostOnA, "game:state", 15_000);
    hostOnA.emit("room:start", { fillWithBots: true });
    await dealt;
    await eventually(
      async () => (await observer.query("SELECT 1 FROM active_games WHERE room_id = $1", [room.roomId])).rowCount,
      "the deal to be persisted",
      10_000
    );
    const ownerId = await eventually(() => peer.rt.peers.instanceOf(host.user.id), "the host's presence entry", 10_000);
    await eventually(() => peer.rt.peers.up(ownerId), "the peer to hear the owner", 10_000);
    assert.equal((await peer.rt.presence.onlineAmong([host.user.id]))?.get(host.user.id), true, "the host was never online to the peer");

    await stopInstance(owner.child);
    await eventually(
      async () => (await peer.rt.presence.onlineAmong([host.user.id]))?.get(host.user.id) === null,
      "the host to stop counting as connected once its instance's subscription went",
      // Well inside the owner's liveness, which outlives the kill by INSTANCE_TTL_MS less one beat.
      INSTANCE_TTL_MS - 2 * HEARTBEAT_MS
    );
    // Inside the owner's liveness, which outlives the kill by up to INSTANCE_TTL_MS: the host still has a presence entry.
    assert.equal(await peer.rt.peers.instanceOf(host.user.id), ownerId);
    assert.equal(await resumeOrphanedTables(peer.rt), false, "the wake read a pass it could not settle as settled, so it would not retry");
    assert.equal(activeGames.has(room.roomId), false, "a table nobody is connected to was woken");
  });

  test("between rounds, runs out its next-round vote deadline at a peer", { timeout: 180_000 }, async (t) => {
    // A deadline at the owner that never runs out before the kill.
    const { owner, room, host, guest, humans } = await tableOwnedElsewhere("v", { MURLAN_VOTE_DEADLINE_MS: String(CLOCK_CEILING_MS) });
    process.env.MURLAN_VOTE_DEADLINE_MS = String(VOTE_DEADLINE_MS);
    t.after(() => delete process.env.MURLAN_VOTE_DEADLINE_MS);
    await playRoundOut([host, guest], () => host.emit("game:rejoin", { roomId: room.roomId }), 90_000);
    const seated = async () =>
      (await observer.query<{ user_id: string }>("SELECT user_id FROM room_players WHERE room_id = $1 AND user_id = ANY($2)", [room.roomId, humans])).rows.map((r) => r.user_id);
    assert.equal((await seated()).length, 2, "a seat went before the owner died");
    const [hostId, guestId] = humans;
    assert.deepEqual(await host.timeout(5_000).emitWithAck("game:rematch_vote", { wants: true }), { ok: true });
    await eventually(
      async () => {
        const { rows } = await observer.query<{ game_state: { match: { rematchVotes?: string[] } } }>(
          "SELECT game_state FROM active_games WHERE room_id = $1",
          [room.roomId]
        );
        return rows[0]?.game_state.match.rematchVotes?.includes(hostId!);
      },
      "the host's vote to reach the owner's row",
      10_000
    );
    const deals: WireGameState[] = [];
    host.on("game:state", (state: WireGameState) => {
      if (!state.roundOver) deals.push(state);
    });
    const takeoversBefore = await scraped("table_takeovers_total");

    await stopInstance(owner.child);
    // The guest never votes, so the deadline releases that seat (docs/product/GAME-RULES.md § Decisions): the sign its clock ran.
    await eventually(async () => !(await seated()).includes(guestId!), "the vote deadline to run out after the owner died", RESUMED_WITHIN_MS + VOTE_DEADLINE_MS);
    await eventually(() => deals.length > 0, "the host, who voted before the owner died, to be dealt the next round", 10_000);
    assert.deepEqual(await seated(), [hostId], "the deadline released the host, who had voted");
    assert.equal(await scraped("table_takeovers_total") - takeoversBefore, 1, "the peer did not take the table over exactly once");
  });
});
