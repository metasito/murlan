// tests/integration/pushTokens.test.ts — the device registry, and the invite
// that would otherwise be dropped.
//
// tests/server/pushShape.test.ts covers what is sent to Expo. What it cannot reach is
// the part that only exists against a real database: that re-registering a
// device overwrites rather than accumulates, that deleting an account takes
// its devices with it, and that an invite to a friend who is not connected
// now goes somewhere instead of returning early.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";
import { connectAs, DEADLINE_SCALE, eventually, register, waitFor, type TestSocket } from "../helpers/client.ts";
import { isShownOnline } from "../../server/socket/socketRegistry.ts";
import { translate } from "../../shared/i18n.ts";
import { createServer, type Server } from "node:http";
import { whileUserLocked } from "../helpers/userLock.ts";
import { savePushToken, MAX_DEVICES_PER_USER as maxDevices } from "../../server/socket/push.ts";

/**
 * Stands in for Expo's push service.
 *
 * Set before the app is imported: server/socket/push.ts reads the override at module
 * load. Without it this suite would post invented tokens to Expo's production
 * endpoint on every run.
 */
const received: unknown[][] = [];
let expoStub: Server;

async function startExpoStub(): Promise<void> {
  expoStub = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      received.push(JSON.parse(body));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ status: "ok" }] }));
    });
  });
  await new Promise<void>((resolve) => expoStub.listen(0, "127.0.0.1", resolve));
  const port = (expoStub.address() as { port: number }).port;
  process.env.MURLAN_EXPO_PUSH_URL = `http://127.0.0.1:${port}/send`;
}

const TOKEN_A = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]";
const TOKEN_B = "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]";

describe("push token registry", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;

  before(async () => {
    await startExpoStub();
    server = await startTestServer();
  });

  after(async () => {
    await server.stop();
    await new Promise<void>((resolve) => expoStub.close(() => resolve()));
  });

  /** Waits for the stub to see a request, so the fire-and-forget send lands. */
/**
   * A real waiting room to invite into. An invite now references its room by
   * foreign key, so a made-up code is refused — which is the point: it could
   * never have been joined.
   */
  async function roomFor(client: { socket: TestSocket }): Promise<string> {
    const made = waitFor(client.socket, "room:state");
    client.socket.emit("room:create", { gameMode: "free_for_all", maxPlayers: 4 });
    return (await made).code;
  }

  const waitForPush = (timeoutMs = 3_000): Promise<unknown[]> =>
    eventually(() => received.shift(), "a push to be sent", timeoutMs);

  /** The server itself has seen `userId` go: what the invite asks before it chooses a push. */
  const offline = (userId: string) =>
    eventually(async () => !(await isShownOnline(userId)), `${userId} to be offline`);

  const post = (cookie: string, body: unknown) =>
    fetch(`${server.url}/api/push/token`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const logout = (cookie: string) =>
    fetch(`${server.url}/api/auth/logout`, { method: "POST", headers: { cookie } });

  const rowsFor = async (userId: string) =>
    server.query("SELECT token, platform FROM push_tokens WHERE user_id = $1", [userId]);

  test("a device registers, and registering again does not duplicate it", async () => {
    const ana = await connectAs(server, "push_ana");
    try {
      assert.equal((await post(ana.cookie, { token: TOKEN_A, platform: "ios" })).status, 200);
      assert.equal((await rowsFor(ana.user.id)).length, 1);

      // The same phone opening the Friends screen again. The token is keyed on
      // itself precisely so this is one upsert and not a second row.
      assert.equal((await post(ana.cookie, { token: TOKEN_A, platform: "ios" })).status, 200);
      const rows = await rowsFor(ana.user.id);
      assert.equal(rows.length, 1, "re-registering the same device must overwrite");

      // A second device is a second row: an invite should reach both.
      await post(ana.cookie, { token: TOKEN_B, platform: "android" });
      assert.equal((await rowsFor(ana.user.id)).length, 2);
      assert.deepEqual(
        (await rowsFor(ana.user.id)).map((r) => r.platform).sort(),
        ["android", "ios"]
      );
    } finally {
      ana.socket.close();
    }
  });

  test("logging out withdraws only this session's device", async () => {
    const ana = await connectAs(server, "push_out");
    try {
      const secondPhone = await fetch(`${server.url}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: "push_out", password: "murlan-test-pw" }),
      });
      assert.equal(secondPhone.status, 200, await secondPhone.clone().text());
      await post(ana.cookie, { token: TOKEN_A, platform: "ios" });
      await post(secondPhone.headers.get("set-cookie")!, { token: TOKEN_B, platform: "android" });

      const res = await logout(ana.cookie);
      assert.equal(res.status, 200);

      const rows = await rowsFor(ana.user.id);
      assert.deepEqual(rows.map((r) => r.token), [TOKEN_B], "the other phone keeps its rows");
    } finally {
      ana.socket.close();
    }
  });

  // The phone changed hands after Ana registered it: her logout must not
  // unregister it from Ben.
  test("a logout leaves a device another account has since taken", async () => {
    const ana = await connectAs(server, "push_idor_a");
    const ben = await connectAs(server, "push_idor_b");
    try {
      await post(ana.cookie, { token: TOKEN_A, platform: "ios" });
      await post(ben.cookie, { token: TOKEN_A, platform: "ios" });

      assert.equal((await logout(ana.cookie)).status, 200);
      assert.deepEqual(
        (await rowsFor(ben.user.id)).map((r) => r.token),
        [TOKEN_A],
        "Ana unregistered Ben's phone"
      );

      assert.equal((await logout(ben.cookie)).status, 200);
      assert.equal((await rowsFor(ben.user.id)).length, 0);
    } finally {
      ana.socket.close();
      ben.socket.close();
    }
  });

  // A token is accepted on an authenticated request and keyed on itself, so
  // without a cap an account could register unlimited well-formed tokens: rows
  // that never expire, and that every later invite would fan out to in one
  // request to Expo. The rate limiter slows that down; only the cap stops it.
  test("an account cannot be reachable on unlimited devices", async () => {
    const ana = await connectAs(server, "push_cap");
    try {
      const tokens = Array.from(
        { length: maxDevices + 3 },
        (_, i) => `ExponentPushToken[cap${String(i).padStart(18, "0")}]`
      );
      for (const token of tokens) {
        assert.equal((await post(ana.cookie, { token, platform: "ios" })).status, 200);
      }

      const rows = await rowsFor(ana.user.id);
      assert.equal(rows.length, maxDevices, "the oldest devices are forgotten");

      // The ones kept are the most recent, so the phone in the player's hand
      // is never the one dropped.
      const kept = (
        await server.query<{ token: string }>("SELECT token FROM push_tokens WHERE user_id = $1", [ana.user.id])
      ).map((r) => r.token);
      assert.deepEqual(kept.sort(), tokens.slice(-maxDevices).sort());
    } finally {
      ana.socket.close();
    }
  });

  test("a malformed token is refused rather than stored", async () => {
    const ana = await connectAs(server, "push_bad");
    try {
      for (const token of ["", "not-a-token", "ExponentPushToken", `x`.repeat(300)]) {
        const res = await post(ana.cookie, { token, platform: "ios" });
        assert.ok(res.status >= 400, `${JSON.stringify(token.slice(0, 20))} was accepted`);
      }
      assert.equal((await rowsFor(ana.user.id)).length, 0);
    } finally {
      ana.socket.close();
    }
  });

  test("an unauthenticated caller cannot register a token", async () => {
    const res = await fetch(`${server.url}/api/push/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: TOKEN_A, platform: "ios" }),
    });
    assert.equal(res.status, 401);
  });

  // Every other table naming a user cascades on delete and this one must too:
  // a token is a handle on someone's phone, and it has no business outliving
  // the account that registered it.
  test("deleting an account takes its devices with it", async () => {
    const ana = await connectAs(server, "push_del");
    await post(ana.cookie, { token: TOKEN_A, platform: "ios" });
    assert.equal((await rowsFor(ana.user.id)).length, 1);

    const res = await fetch(`${server.url}/api/users/me`, {
      method: "DELETE",
      headers: { cookie: ana.cookie },
    });
    assert.equal(res.status, 200, await res.text());
    ana.socket.close();

    assert.equal((await rowsFor(ana.user.id)).length, 0);
  });

  // The reason the feature exists. Before this, friend:invite returned early
  // when the friend held no socket and the invite was simply lost.
  test("an invite to a connected friend still arrives over the socket", async () => {
    const ana = await connectAs(server, "push_inv_a");
    const ben = await connectAs(server, "push_inv_b");
    try {
      await fetch(`${server.url}/api/friends/add`, {
        method: "POST",
        headers: { cookie: ana.cookie, "content-type": "application/json" },
        body: JSON.stringify({ username: ben.user.username }),
      });
      const requests = (await (
        await fetch(`${server.url}/api/friends/requests`, { headers: { cookie: ben.cookie } })
      ).json()) as { id: string }[];
      assert.equal(requests.length, 1, "the friend request was not created");
      const accepted = await fetch(`${server.url}/api/friends/accept/${requests[0].id}`, {
        method: "POST",
        headers: { cookie: ben.cookie },
      });
      assert.equal(accepted.status, 200, await accepted.text());

      const code = await roomFor(ana);
      const invited = waitFor(ben.socket, "friend:invite");
      ana.socket.emit("friend:invite", { friendUserId: ben.user.id, roomCode: code });
      const payload = await invited;

      assert.equal(payload.roomCode, code);
      assert.equal(payload.from, ana.user.username);
      assert.equal(received.length, 0, "a connected friend saw it on screen; a push would be noise");
    } finally {
      ana.socket.close();
      ben.socket.close();
    }
  });

  // The whole point of the feature. This path used to be `return`.
  test("an invite to a friend who is not connected becomes a notification", async () => {
    const ana = await connectAs(server, "push_off_a");
    const ben = await connectAs(server, "push_off_b");
    try {
      await fetch(`${server.url}/api/friends/add`, {
        method: "POST",
        headers: { cookie: ana.cookie, "content-type": "application/json" },
        body: JSON.stringify({ username: ben.user.username }),
      });
      const requests = (await (
        await fetch(`${server.url}/api/friends/requests`, { headers: { cookie: ben.cookie } })
      ).json()) as { id: string }[];
      await fetch(`${server.url}/api/friends/accept/${requests[0].id}`, {
        method: "POST",
        headers: { cookie: ben.cookie },
      });

      await post(ben.cookie, { token: TOKEN_A, platform: "ios" });
      await post(ben.cookie, { token: TOKEN_B, platform: "android" });

      // Ben puts the phone down. His socket is what used to make the invite
      // reachable, and its absence is what used to make it vanish.
      const code = await roomFor(ana);
      ben.socket.close();
      await offline(ben.user.id);

      ana.socket.emit("friend:invite", { friendUserId: ben.user.id, roomCode: code });
      const sent = (await waitForPush()) as {
        to: string;
        title: string;
        body: string;
        data?: { roomCode?: string };
      }[];

      assert.equal(sent.length, 2, "both of his devices are told");
      assert.deepEqual(sent.map((m) => m.to).sort(), [TOKEN_A, TOKEN_B].sort());
      for (const message of sent) {
        assert.match(message.body, new RegExp(ana.user.username));
        // Tapping it has to be able to reach the table that is waiting.
        assert.equal(message.data?.roomCode, code);
      }
    } finally {
      ana.socket.close();
      ben.socket.close();
    }
  });

  // Nothing on the client can fix this after the fact: the OS draws the
  // notification from what the server sent.
  test("each device is written in the language that device registered", async () => {
    const ana = await connectAs(server, "push_loc_a");
    const ben = await connectAs(server, "push_loc_b");
    try {
      await fetch(`${server.url}/api/friends/add`, {
        method: "POST",
        headers: { cookie: ana.cookie, "content-type": "application/json" },
        body: JSON.stringify({ username: ben.user.username }),
      });
      const requests = (await (
        await fetch(`${server.url}/api/friends/requests`, { headers: { cookie: ben.cookie } })
      ).json()) as { id: string }[];
      await fetch(`${server.url}/api/friends/accept/${requests[0].id}`, {
        method: "POST",
        headers: { cookie: ben.cookie },
      });

      await post(ben.cookie, { token: TOKEN_A, platform: "ios", locale: "it" });
      await post(ben.cookie, { token: TOKEN_B, platform: "android", locale: "sq" });

      const code = await roomFor(ana);
      ben.socket.close();
      await offline(ben.user.id);

      ana.socket.emit("friend:invite", { friendUserId: ben.user.id, roomCode: code });
      const sent = (await waitForPush()) as { to: string; body: string }[];

      const bodyOf = (token: string) => sent.find((m) => m.to === token)?.body;
      assert.equal(
        bodyOf(TOKEN_A),
        translate("it", "server.FRIEND_INVITE", { username: ana.user.username })
      );
      assert.equal(
        bodyOf(TOKEN_B),
        translate("sq", "server.FRIEND_INVITE", { username: ana.user.username })
      );
      // The floor: two identical bodies would satisfy nothing above if the
      // catalogues ever converged, and would mean the locale was never read.
      assert.notEqual(bodyOf(TOKEN_A), bodyOf(TOKEN_B));
    } finally {
      ana.socket.close();
      ben.socket.close();
    }
  });

  test("a stranger cannot make the server send a notification", async () => {
    const ana = await connectAs(server, "push_str_a");
    const ben = await connectAs(server, "push_str_b");
    try {
      await post(ben.cookie, { token: TOKEN_A, platform: "ios" });
      ben.socket.close();
      await offline(ben.user.id);

      // No friendship was ever accepted between these two.
      const reply = await ana.socket
        .timeout(5_000 * DEADLINE_SCALE)
        .emitWithAck("friend:invite", { friendUserId: ben.user.id, roomCode: "ZZZ999" });
      assert.deepEqual(reply, { ok: false, code: "NOT_FRIENDS" });

      assert.equal(received.length, 0, "the friendship check must gate the push too");
    } finally {
      ana.socket.close();
      ben.socket.close();
    }
  });

  test("two devices registering at the cap wait on the row lock, and both are kept", async () => {
    const ana = await connectAs(server, "push_race");
    try {
      for (let i = 0; i < maxDevices; i++) {
        const token = `ExponentPushToken[old${String(i).padStart(18, "0")}]`;
        assert.equal((await post(ana.cookie, { token, platform: "ios" })).status, 200);
      }
      const fresh = ["ExponentPushToken[race000000000000000001]", "ExponentPushToken[race000000000000000002]"];
      await whileUserLocked([ana.user.id], () => fresh.map((t) => savePushToken(ana.user.id, t, "ios", "en")));

      const kept = (await rowsFor(ana.user.id)).map((r) => r.token as string);
      assert.equal(kept.length, maxDevices);
      for (const t of fresh) assert.ok(kept.includes(t), `${t} was pruned by the other registration`);
    } finally {
      ana.socket.close();
    }
  });
});

describe("web push subscriptions", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    await server.stop();
  });

  const subscription = (name: string) => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
    p256dh: "B".repeat(87),
    auth: "a".repeat(22),
  });
  const post = (cookie: string, path: string, body?: unknown) =>
    fetch(`${server.url}${path}`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const endpointsOf = async (userId: string) =>
    (await server.query("SELECT endpoint FROM web_push_subscriptions WHERE user_id = $1", [userId])).map((r) => r.endpoint as string);

  test("a server without keys boots, and offers none", async () => {
    const { cookie } = await register(server, "web_nokey");
    const res = await fetch(`${server.url}/api/push/web`, { headers: { cookie } });
    assert.deepEqual(await res.json(), { publicKey: null });
  });

  test("a browser subscribes once, to a push service only, and logout forgets it", async () => {
    const { user, cookie } = await register(server, "web_sub");
    for (const endpoint of ["https://127.0.0.1/x", "http://fcm.googleapis.com/x"]) {
      assert.equal((await post(cookie, "/api/push/web", { ...subscription("x"), endpoint })).status, 400, endpoint);
    }
    assert.equal((await post(cookie, "/api/push/web", subscription("one"))).status, 200);
    assert.equal((await post(cookie, "/api/push/web", subscription("one"))).status, 200);
    assert.deepEqual(await endpointsOf(user.id), [subscription("one").endpoint]);

    assert.equal((await post(cookie, "/api/auth/logout")).status, 200);
    assert.deepEqual(await endpointsOf(user.id), []);
  });
});
