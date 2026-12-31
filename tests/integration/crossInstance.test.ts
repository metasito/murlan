// tests/integration/crossInstance.test.ts — two servers, one database.
//
// Every other integration suite boots one app in this process, which is the one
// shape that cannot see this class of defect: `io.to(...)` reaches the sockets
// the calling process holds, so with a single instance it is always right.
// Production deploys with no instance cap, and there the same call reached half
// the room.
//
// So this spawns two real servers against one schema and asserts across them.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import {
  connectSocket as connectTo,
  eventually,
  intent,
  leaveRooms,
  nothingArrives,
  openSocket,
  settled,
  waitFor,
  waitForOrNull,
  waitForWhere,
  type TestSocket,
} from "../helpers/client.ts";
import { dropSchema, hasDatabase, scopedDatabaseUrl, skipMessage } from "../helpers/testServer.ts";
import { dropKeyspace } from "../helpers/redisKeys.ts";
import { createClient } from "redis";
import { keyspace } from "../../server/store/redis.ts";
import { startProxy, targetOf, viaProxy, type Proxy } from "../helpers/tcpProxy.ts";
import { boot, stopInstance, type Instance } from "../helpers/instance.ts";
import { openAdmin } from "../helpers/admin.ts";
import { playRoundOut } from "../helpers/gameDriver.ts";
import { uniqueUsername } from "../e2e/helpers/uniqueUsername.ts";
import { userStore } from "../../server/store/userStore.ts";
import { replaceAuthCode } from "../../server/http/authTokens.ts";
import { closeDatabase, db, openDatabase } from "../../server/store/db.ts";
import { eq } from "drizzle-orm";
import { roomPlayers } from "../../shared/schema.ts";
import { CLOCK_CEILING_MS } from "../../shared/clock.ts";

const PORTS: number[] = [];
/** Short, so the "was it re-sent?" window below is seconds rather than tens. */
const ACK_TIMEOUT_MS = 700;

async function register(port: number, username: string): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password: "cross-instance-pw", email: `${username}@example.test` }),
  });
  const text = await res.text();
  assert.equal(res.status, 202, `register ${username}: ${text}`);
  return (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
}

const at = (port: number) => `http://127.0.0.1:${port}`;

const connectSocket = (port: number, cookie: string) => connectTo(at(port), { cookie });

describe("broadcasts cross server instances", {
  skip: hasDatabase() ? false : skipMessage(),
}, () => {
  const schema = `xinst_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const baseUrl = process.env.DATABASE_URL!;
  const scoped = scopedDatabaseUrl(baseUrl, schema);
  /** Every statement both servers send Postgres, as the bytes that carry it. */
  const sent = { text: "" };
  let pgProxy: Proxy;
  const statementsMatching = (pattern: RegExp) => sent.text.match(pattern)?.length ?? 0;
  const instances: Instance[] = [];
  const sockets: TestSocket[] = [];
  let aCookie = "";
  let bCookie = "";
  let aSocket: TestSocket;
  let bSocket: TestSocket;
  let aName = "";
  let bName = "";

  before(async () => {
    // Creates the schema the child-process servers are then pointed at.
    const admin = new pg.Pool({ connectionString: baseUrl });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.end();
    pgProxy = await startProxy(targetOf(baseUrl, 5432), {
      onClientBytes: (chunk) => {
        sent.text += chunk.toString("latin1");
      },
    });

    // Sequentially: both run `ensureSchema` against the same empty schema, and
    // `CREATE TYPE` is not idempotent against a concurrent identical one.
    for (let n = 0; n < 2; n++) instances.push(await boot(scopedDatabaseUrl(viaProxy(baseUrl, pgProxy), schema), {
      MURLAN_STATE_ACK_TIMEOUT_MS: String(ACK_TIMEOUT_MS),
      // Nothing here plays a round; an AFK auto-move mid-assertion would be
      // state arriving for a reason that is not a re-send.
      MURLAN_AFK_TIMEOUT_MS: String(CLOCK_CEILING_MS),
    }));
    PORTS.push(...instances.map((i) => i.port));

    aName = uniqueUsername("xa");
    bName = uniqueUsername("xb");
    aCookie = await register(PORTS[0], aName);
    bCookie = await register(PORTS[1], bName);
    aSocket = await connectSocket(PORTS[0], aCookie);
    bSocket = await connectSocket(PORTS[1], bCookie);
    sockets.push(aSocket, bSocket);
  });

  after(async () => {
    for (const s of sockets) s.close();
    for (const i of instances) i.child.kill("SIGKILL");
    await pgProxy?.close();
    try {
      await dropKeyspace(scoped);
      await dropSchema(baseUrl, schema);
    } finally {
      process.env.DATABASE_URL = baseUrl;
    }
  });

  test("a room broadcast reaches the player on the other instance", async () => {
    const created = waitFor(aSocket, "room:state");
    aSocket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 2 });
    const room = await created;
    assert.ok(room, "instance 1 never answered room:create");

    const aHears = waitFor(aSocket, "room:state");
    bSocket.emit("room:join", { code: room.code });

    const aState = await aHears;
    assert.ok(
      aState,
      "the host was never told the other instance's player joined — io.to(roomId) " +
        "did not leave the process that called it"
    );
    assert.equal(aState.players.length, 2);
  });

  test("presence sees an account connected to the other instance", async () => {
    const add = await fetch(`http://127.0.0.1:${PORTS[0]}/api/friends/add`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: aCookie },
      body: JSON.stringify({ username: bName }),
    });
    assert.equal(add.status, 200, await add.text());

    const listRes = await fetch(`http://127.0.0.1:${PORTS[1]}/api/friends/requests`, {
      headers: { cookie: bCookie },
    });
    const requests = JSON.parse(await listRes.text()) as { id: string }[];
    assert.equal(requests.length, 1, "the friend request did not reach the other instance's database view");

    // The accept happens on instance 2 and the person who must hear about it
    // is on instance 1 — `emitToUser` addresses the account, not a socket, so
    // this is delivered by the adapter or not at all.
    const accepted = waitFor(aSocket, "friend:request_accepted");
    const accept = await fetch(
      `http://127.0.0.1:${PORTS[1]}/api/friends/accept/${requests[0].id}`,
      { method: "POST", headers: { cookie: bCookie } }
    );
    assert.equal(accept.status, 200, await accept.text());
    const notice = await accepted;
    assert.ok(
      notice,
      "the requester was never told their friend request was accepted on the " +
        "other instance"
    );
    assert.equal(notice.by, bName);

    const list = waitFor(aSocket, "friend:online_list");
    aSocket.emit("friend:get_online_list", {});
    const payload = await list;
    assert.ok(payload, "no online list came back");
    assert.equal(
      payload.onlineIds.length,
      1,
      "a friend connected to the other instance read as offline — presence is " +
        "still answering from this process's own rooms"
    );
  });

  test("one account cannot hold a socket on each instance", async () => {
    // The singleton rule was enforced through `userSocketMap` and
    // `io.sockets.sockets`, both of which only know this process — so a second
    // connection elsewhere was simply not seen, and the account held two live
    // sockets. Its own game screen would then be driven by two servers.
    const extraCookie = await register(PORTS[0], uniqueUsername("xc"));
    const first = await connectSocket(PORTS[0], extraCookie);
    sockets.push(first);

    const dropped = waitForOrNull(first, "disconnect", 6_000);
    const told = waitFor(first, "socket:error");

    const second = await connectSocket(PORTS[1], extraCookie);
    sockets.push(second);

    assert.notEqual(
      await dropped,
      null,
      "the socket on the other instance stayed live — one account now has two"
    );
    assert.equal(second.connected, true, "the arriving socket must be the one that survives");
    assert.equal((await told)?.code, "SESSION_REPLACED", "the replaced client must be told why");
  });

  async function post(port: number, path: string, cookie: string, body?: unknown) {
    return fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body ?? {}),
    });
  }

  async function login(port: number, username: string): Promise<string> {
    const res = await post(port, "/api/auth/login", "", { username, password: "cross-instance-pw" });
    assert.equal(res.status, 200, await res.text());
    return (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  }

  async function userIdOf(cookie: string): Promise<string> {
    const res = await fetch(`http://127.0.0.1:${PORTS[0]}/api/auth/me`, { headers: { cookie } });
    return ((await res.json()) as { id: string }).id;
  }

  async function ticketFor(cookie: string): Promise<string> {
    const res = await post(PORTS[0], "/api/auth/socket-ticket", cookie);
    assert.equal(res.status, 200);
    return ((await res.json()) as { ticket: string }).ticket;
  }

  async function connectTicket(port: number, ticket: string): Promise<TestSocket | null> {
    const opened = await openSocket(at(port), { ticket });
    return opened.ok ? opened.socket : null;
  }

  async function closed(socket: TestSocket): Promise<boolean> {
    return (await waitForOrNull(socket, "disconnect", 6_000)) !== null;
  }

  /** Signed in over instance 1, socket on instance 2. */
  async function accountOnSecond(tag: string) {
    const name = uniqueUsername(`x${tag}`);
    const cookie = await register(PORTS[0], name);
    const socket = await connectSocket(PORTS[1], cookie);
    sockets.push(socket);
    return { name, cookie, socket, id: await userIdOf(cookie) };
  }

  /** Runs `work` with this process's own store open on the servers' schema. */
  async function withDatabase<T>(work: () => Promise<T>): Promise<T> {
    process.env.DATABASE_URL = scoped;
    openDatabase();
    try {
      return await work();
    } finally {
      await (await closeDatabase()).ended;
    }
  }

  test("a password reset on one instance cuts the socket on the other", async () => {
    const acct = await accountOnSecond("rs");
    const code = await withDatabase(async () => {
      await userStore.markEmailVerified(acct.id, `${acct.name}@example.test`);
      return replaceAuthCode({ userId: acct.id, email: `${acct.name}@example.test`, purpose: "password_reset", ttlMs: 60_000 });
    });

    const cut = closed(acct.socket);
    const res = await post(PORTS[0], "/api/auth/reset-password", "", {
      email: `${acct.name}@example.test`,
      code,
      newPassword: "cross-instance-pw-2",
    });
    assert.equal(res.status, 200, await res.text());
    assert.equal(await cut, true, "the socket on the other instance outlived the reset");
  });

  test("a password change on one instance cuts another session's socket on the other", async () => {
    const acct = await accountOnSecond("cp");
    const otherDevice = await login(PORTS[0], acct.name);
    const cut = closed(acct.socket);
    const res = await post(PORTS[0], "/api/auth/change-password", otherDevice, {
      currentPassword: "cross-instance-pw",
      newPassword: "cross-instance-pw-2",
    });
    assert.equal(res.status, 200, await res.text());
    assert.equal(await cut, true, "the socket on the other instance outlived the change");
  });

  test("a logout on one instance cuts that session's socket on the other", async () => {
    const acct = await accountOnSecond("lo");
    const cut = closed(acct.socket);
    assert.equal((await post(PORTS[0], "/api/auth/logout", acct.cookie)).status, 200);
    assert.equal(await cut, true, "the socket on the other instance outlived the logout");
  });

  test("a ticket is single-use across instances, and dies with its session", async () => {
    const cookie = await register(PORTS[0], uniqueUsername("xtk"));
    const ticket = await ticketFor(cookie);
    const first = await connectTicket(PORTS[0], ticket);
    assert.ok(first, "a fresh ticket must connect");
    sockets.push(first);
    assert.equal(await connectTicket(PORTS[1], ticket), null, "the other instance accepted a spent ticket");

    const unspent = await ticketFor(cookie);
    assert.equal((await post(PORTS[0], "/api/auth/logout", cookie)).status, 200);
    assert.equal(await connectTicket(PORTS[1], unspent), null, "a ticket outlived its session");
  });

  const suspendAsAdmin = async (leaver: { id: string }) => {
    const admin = await accountOnSecond("ad");
    await withDatabase(() => openAdmin({ url: at(PORTS[0]) }, { userId: admin.id, cookie: admin.cookie }));
    return fetch(`${at(PORTS[0])}/admin/users/${leaver.id}/suspend`, {
      method: "POST",
      headers: { cookie: admin.cookie },
      redirect: "manual",
    });
  };
  const deleteOwn = (leaver: { cookie: string }) =>
    fetch(`${at(PORTS[0])}/api/users/me`, { method: "DELETE", headers: { cookie: leaver.cookie } });

  for (const { doing, end, status } of [
    { doing: "deleting", end: deleteOwn, status: 200 },
    { doing: "suspending", end: suspendAsAdmin, status: 303 },
  ]) test(`${doing} an account on one instance ends its seat and socket on the other`, async () => {
    const host = await accountOnSecond("dh");
    const leaver = await accountOnSecond("dl");
    const created = waitFor(host.socket, "room:state");
    host.socket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 2 });
    const room = await created;
    assert.ok(room, "instance 2 never answered room:create");
    const joined = waitFor(host.socket, "room:state");
    leaver.socket.emit("room:join", { code: room.code });
    assert.ok(await joined, "the join never reached the host");
    const dealt = waitFor(leaver.socket, "game:state", 15_000);
    host.socket.emit("room:start", {});
    assert.ok(await dealt, "the game never started");

    const left = waitFor(host.socket, "game:player_left");
    const cut = closed(leaver.socket);
    const res = await end(leaver);
    assert.equal(res.status, status, await res.text());
    assert.equal(await cut, true, "the account's socket on the other instance stayed live");
    assert.equal((await left)?.userId, leaver.id, "the account's seat was never vacated");
    const seats = await withDatabase(() => db().select().from(roomPlayers).where(eq(roomPlayers.userId, leaver.id)));
    assert.deepEqual(seats, [], "the account is still seated in the room's rows");
  });

  test("an acknowledged game:state is not re-sent across instances", async () => {
    // #554 sends every game:state with `.timeout(...)` and re-sends once if the
    // acknowledgement does not come back. An adapter that cannot carry an ack
    // makes that fire on every broadcast to every recipient — the server
    // doubles its own traffic and heals nothing. The observable form is a
    // second copy arriving after the ack timeout.
    let received = 0;
    bSocket.on("game:state", (_state, ack?: () => void) => {
      received += 1;
      ack?.();
    });

    const armed = waitForWhere(bSocket, "game:state", (state) => state.turnDeadlineMs !== undefined);
    aSocket.emit("room:start", {});
    await armed;
    assert.ok(received > 0, "the game never started across the two instances");

    await nothingArrives(bSocket, "game:state", {
      ms: ACK_TIMEOUT_MS * 4,
      why:
        "game:state arrived again after the acknowledgement window — the ack did " +
        "not cross instances, so every broadcast is being re-sent",
    });
  });

  /** A fresh two-seat table, both seats human, hosted from instance 1. */
  async function openTable(): Promise<{ roomId: string; code: string }> {
    await leaveRooms([aSocket, bSocket]);
    const created = waitFor(aSocket, "room:state");
    aSocket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 2 });
    const room = await created;
    assert.ok(room, "instance 1 never answered room:create");

    const seated = waitFor(aSocket, "room:state");
    bSocket.emit("room:join", { code: room.code });
    assert.ok(await seated, "the join never reached the host");
    return room;
  }

  test("no server listens on Postgres for its cluster traffic", () => {
    assert.ok(statementsMatching(/SELECT 1|select/gi) > 0, "the tap saw no statement at all");
    assert.equal(statementsMatching(/LISTEN\s/gi), 0, "a server parked a LISTEN on Postgres");
  });

  test("a player on the other instance can play the round out", async () => {
    // `room:start` runs on instance 1, so the game lives in instance 1's
    // `activeGames`. Every move the other player makes arrives at instance 2,
    // which holds no copy of it — and answered `NO_LIVE_GAME`, so the table
    // was playable by exactly the half of it that happened to land on the
    // instance that dealt.
    await openTable();
    sent.text = "";
    const over = await playRoundOut(
      [aSocket, bSocket],
      () => aSocket.emit("room:start"),
      45_000
    );
    assert.ok(over, "the round never finished");
    assert.ok(statementsMatching(/active_games/g) > 0, "the tap saw none of the round's writes");
    assert.equal(statementsMatching(/pg_notify/gi), 0, "a played round still sent its messages through Postgres");
  });

  /** Redis as the two servers see it: where an account is, and how long each instance's inbox is. */
  const newRedis = () => createClient({ url: process.env.REDIS_URL });
  async function withRedis<T>(read: (redis: ReturnType<typeof newRedis>, key: (name: string) => string) => Promise<T>): Promise<T> {
    const redis = newRedis();
    redis.on("error", () => {});
    await redis.connect();
    try {
      return await read(redis, (name) => `${keyspace(scoped)}:${name}`);
    } finally {
      redis.destroy();
    }
  }
  const instanceOf = (userId: string) =>
    withRedis((redis, key) => redis.get(key(`online:${userId}`))).then((entry) => {
      const id = entry?.split("|")[0];
      assert.ok(id, `${userId} has no presence entry`);
      return id;
    });
  const inboxLength = (instance: string) => withRedis((redis, key) => redis.xLen(key(`inbox:${instance}`)));

  test("one publish reaching both instances puts one message in the other's inbox and none in its own", async () => {
    await openTable();
    const dealt = waitFor(bSocket, "game:state", 15_000);
    aSocket.emit("room:start", {});
    assert.ok(await dealt, "the game never started");
    await settled(bSocket);
    await settled(aSocket);

    const [aInstance, bInstance] = await Promise.all([instanceOf(await userIdOf(aCookie)), instanceOf(await userIdOf(bCookie))]);
    assert.notEqual(aInstance, bInstance, "the two players are not on two instances");
    const before = await Promise.all([inboxLength(aInstance), inboxLength(bInstance)]);

    const heardHere = waitFor(aSocket, "game:reaction");
    const heardThere = waitFor(bSocket, "game:reaction");
    assert.equal((await intent(aSocket, "game:reaction", { emoji: "👏" })).ok, true, "the reaction was refused");
    assert.ok(await heardHere, "the player on the owning instance never heard the reaction");
    assert.ok(await heardThere, "the player on the other instance never heard the reaction");

    const after = await Promise.all([inboxLength(aInstance), inboxLength(bInstance)]);
    assert.equal(after[1] - before[1], 1, "the other instance was not sent exactly one message");
    assert.equal(after[0] - before[0], 0, "a recipient on the owning instance was reached through an inbox");
  });

  test("a phrase is heard once on both instances, whichever one its speaker is on", async () => {
    await openTable();
    const dealt = waitFor(bSocket, "game:state", 15_000);
    aSocket.emit("room:start", {});
    assert.ok(await dealt, "the game never started");
    await settled(bSocket);
    await settled(aSocket);
    const ids = await Promise.all([userIdOf(aCookie), userIdOf(bCookie)]);
    const [aInstance, bInstance] = await Promise.all(ids.map(instanceOf));
    assert.notEqual(aInstance, bInstance, "the two players are not on two instances");

    const heard: { by: string; phrase: string; userId: string }[] = [];
    aSocket.on("game:phrase", ({ phrase, userId }) => heard.push({ by: "a", phrase, userId }));
    bSocket.on("game:phrase", ({ phrase, userId }) => heard.push({ by: "b", phrase, userId }));
    for (const [from, phrase, userId] of [[aSocket, "wellPlayed", ids[0]], [bSocket, "thanks", ids[1]]] as const) {
      heard.length = 0;
      const both = [waitFor(aSocket, "game:phrase"), waitFor(bSocket, "game:phrase")];
      assert.equal((await intent(from, "game:phrase", { phrase })).ok, true, `${phrase} was refused`);
      assert.ok((await Promise.all(both)).every(Boolean), `${phrase} did not reach both instances`);
      await Promise.all([settled(aSocket), settled(bSocket)]);
      assert.deepEqual(heard.sort((x, y) => x.by.localeCompare(y.by)), [{ by: "a", phrase, userId }, { by: "b", phrase, userId }]);
    }
  });

  test("a friend with no presence entry costs no message", async () => {
    const offlineName = uniqueUsername("xo");
    const offlineCookie = await register(PORTS[0], offlineName);
    const notifierCookie = await register(PORTS[0], uniqueUsername("xn"));
    assert.equal((await post(PORTS[0], "/api/friends/add", notifierCookie, { username: offlineName })).status, 200);
    const requests = (await (await fetch(`${at(PORTS[0])}/api/friends/requests`, { headers: { cookie: offlineCookie } })).json()) as { id: string }[];
    assert.equal(requests.length, 1, "the friend request never landed");
    assert.equal((await post(PORTS[0], `/api/friends/accept/${requests[0].id}`, offlineCookie)).status, 200);

    const offlineId = await userIdOf(offlineCookie);
    assert.equal(await withRedis((redis, key) => redis.exists(key(`online:${offlineId}`))), 0, "the friend has a presence entry");
    // Every stream a message for another instance can go on: each inbox, and the adapter's.
    const streams = await withRedis(async (redis, key) => [...(await redis.keys(key("inbox:*"))), key("socket.io")]);
    const lengths = async () => Promise.all(streams.map((k) => withRedis((redis) => redis.xLen(k))));
    const before = await lengths();

    const notifier = await connectSocket(PORTS[0], notifierCookie);
    sockets.push(notifier);
    await settled(notifier);
    assert.deepEqual(await lengths(), before, "telling an offline friend put a message on the cluster");
  });

  test("the table outlives the instance that owned it", async () => {
    const room = await openTable();
    const dealt = waitFor(bSocket, "game:state", 15_000);
    aSocket.emit("room:start", {});
    assert.ok(await dealt, "the game never started");

    // What survives the kill is the `active_games` row, and it is written
    // fire-and-forget after the deal. Killing before it lands would test
    // nothing but the race. Its own pool: both servers are child processes.
    const admin = new pg.Pool({ connectionString: scoped });
    try {
      await eventually(
        async () => (await admin.query("SELECT 1 FROM active_games WHERE room_id = $1", [room.roomId])).rowCount,
        "the deal persisted",
        15_000
      );
    } finally {
      await admin.end();
    }

    // Last, and deliberately destructive: instance 1 holds the only copy of
    // this game, and a table that dies with one process is a table nobody can
    // finish. `game:pass` carries no cards, so a reply of NO_LIVE_GAME can
    // only mean the handler ran and found no table.
    await stopInstance(instances[0].child);

    const reply = await intent(bSocket, "game:pass", { turn: "0" }, 20_000);
    assert.notEqual(reply.ok ? undefined : reply.code, "INVALID_PAYLOAD", "the pass never reached a handler");
    assert.notEqual(
      reply.ok ? undefined : reply.code,
      "NO_LIVE_GAME",
      "the surviving instance never took the table over — the round died with " +
        "the process that dealt it"
    );
  });
});
