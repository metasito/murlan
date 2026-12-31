// tests/integration/admin.test.ts — /admin is a new authenticated surface over
// everyone's data, not another player route.
//
// The half that matters is the refusal. A dashboard that answers the owner is
// only worth having if it answers nobody else, so both directions are driven
// here against the real server: an ordinary signed-in account must get exactly
// what a stranger gets, and neither may learn that the page exists.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";
import { dropped, eventually, openSocket, reconnectWith, register, waitFor } from "../helpers/client.ts";
import { openAdmin } from "../helpers/admin.ts";
import { userStore } from "../../server/store/userStore.ts";
import { replaceAuthCode } from "../../server/http/authTokens.ts";
import { usernameProblem } from "../../shared/username.ts";
import { CLIENT_ERROR_RETENTION_DAYS as retentionDays } from "../../server/http/clientErrors.ts";
import { sweepRetention } from "../../server/game/retention.ts";

describe("the admin dashboard", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  let ownerCookie: string;
  let playerCookie: string;

  before(async () => {
    server = await startTestServer();

    const owner = await register(server, "the_owner");
    ownerCookie = owner.cookie;
    ({ cookie: playerCookie } = await register(server, "a_player"));

    await openAdmin(server, { userId: owner.user.id, cookie: ownerCookie });
  });

  after(async () => {
    await server.stop();
  });

  const get = (cookie?: string) =>
    fetch(`${server.url}/admin`, { headers: cookie ? { cookie } : {} });

  test("a stranger is not told the page exists", async () => {
    const res = await get();

    assert.equal(res.status, 404);
  });

  test("an ordinary account gets exactly what the stranger got", async () => {
    // 404 rather than 403 on purpose: a signed-in player must not be able to
    // confirm that an admin surface is there to be attacked.
    const res = await get(playerCookie);

    assert.equal(res.status, 404);
  });

  test("the owner gets the page", async () => {
    const res = await get(ownerCookie);
    const body = await res.text();

    assert.equal(res.status, 200, body.slice(0, 200));
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    assert.equal(res.headers.get("referrer-policy"), "same-origin", "a browser would send the page's forms with no origin named");
  });

  test("signed in alone, an administrator gets the door, and only their own mailed link opens it, once", async () => {
    const { cookie, user } = await register(server, "second_step");
    const text = async (res: Response) => [res.status, await res.text()] as const;
    const enter = (token: string, as: string) => fetch(`${server.url}/admin/enter?token=${token}`, { headers: { cookie: as }, redirect: "manual" });
    const askLink = (as: string) => fetch(`${server.url}/admin/link`, { method: "POST", headers: { cookie: as } });

    assert.equal((await askLink(cookie)).status, 404, "a player learnt of the door");
    await server.query(`UPDATE "${server.schema}".users SET is_admin = true WHERE id = $1`, [user.id]);
    assert.equal((await askLink(cookie)).status, 403, "a link went to an address nobody verified");
    const swapped = await fetch(`${server.url}/api/auth/add-email`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ email: "somebody.else@example.test" }),
    });
    assert.equal(swapped.status, 403, "a session alone chose where the link goes");
    await server.query(`UPDATE "${server.schema}".users SET email_verified_at = now() WHERE id = $1`, [user.id]);

    const [status, door] = await text(await get(cookie));
    assert.equal(status, 403);
    assert.match(door, /action="\/admin\/link"/);
    assert.doesNotMatch(door, /Signups over time/);
    for (const [method, path] of [["GET", "/api/admin/version"], ["POST", `/admin/users/${user.id}/reset-name`]] as const) {
      assert.equal((await fetch(`${server.url}${path}`, { method, headers: { cookie } })).status, 403, path);
    }

    const sink = path.join(mkdtempSync(path.join(tmpdir(), "murlan-mail-")), "sink.jsonl");
    process.env.MURLAN_MAIL_SINK = sink;
    assert.equal((await askLink(cookie)).status, 200);
    delete process.env.MURLAN_MAIL_SINK;
    const token = /enter\?token=([\w-]+)/.exec(readFileSync(sink, "utf8"))![1]!;

    assert.equal((await enter(token, playerCookie)).status, 404);
    assert.equal((await enter(token, ownerCookie)).status, 403, "another administrator's link opened a session");
    assert.equal((await enter(token, cookie)).status, 303);
    assert.equal((await get(cookie)).status, 200);
    assert.equal((await enter(token, cookie)).status, 403, "the link worked twice");
  });

  test("all seven questions are answered on it", async () => {
    const body = await (await get(ownerCookie)).text();

    for (const question of [
      "Signups over time",
      "Played today / this week",
      "Retention cohorts",
      "Around but not playing",
      "Ladder health",
      "Match balance",
      "Started but never finished",
    ]) {
      assert.ok(body.includes(question), `the page never answers "${question}"`);
    }
  });

  test("a crash report becomes a row, not only a log line", async () => {
    const res = await fetch(`${server.url}/api/client-errors`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: playerCookie },
      body: JSON.stringify({ message: "a crash worth reading later", platform: "web" }),
    });
    assert.equal(res.status, 204);

    // The write is fire-and-forget, so it may land just after the 204.
    const rows = await eventually(async () => {
      const found = await server.query<{ message: string }>(
          `SELECT message FROM "${server.schema}".client_errors WHERE message = $1`,
          ["a crash worth reading later"]
        );
      return found.length >= 1 ? found : null;
    }, "the crash reports to be stored");

    assert.equal(rows.length, 1, "the crash report was never stored");
  });

  test("retention is off the write path, and the scheduled sweep still removes an aged report", async () => {
    await server.query(
      `INSERT INTO "${server.schema}".client_errors (message, fingerprint, occurred_at)
       VALUES ($1, md5($1), now() - make_interval(days => $2))`,
      ["ancient crash", retentionDays + 1]
    );

    const before = await server.query(
      `SELECT 1 FROM "${server.schema}".client_errors WHERE message = $1`,
      ["ancient crash"]
    );
    assert.equal(before.length, 1, "the fixture row was never inserted");

    // recordClientError only queues a row — only sweepRetention() prunes.
    const res = await fetch(`${server.url}/api/client-errors`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: playerCookie },
      body: JSON.stringify({ message: "a fresh crash", platform: "web" }),
    });
    assert.equal(res.status, 204);

    // Fire-and-forget: the fresh row landing is the write having finished, so what it did not also do is settled.
    await eventually(
      async () =>
        (await server.query(`SELECT 1 FROM "${server.schema}".client_errors WHERE message = $1`, ["a fresh crash"]))
          .length > 0,
      "the fresh crash report to be stored"
    );

    const afterWrite = await server.query(
      `SELECT 1 FROM "${server.schema}".client_errors WHERE message = $1`,
      ["ancient crash"]
    );
    assert.equal(
      afterWrite.length,
      1,
      "a write must not prune the table it just grew"
    );

    await sweepRetention();

    const afterSweep = await server.query(
      `SELECT 1 FROM "${server.schema}".client_errors WHERE message = $1`,
      ["ancient crash"]
    );
    assert.equal(
      afterSweep.length,
      0,
      "the scheduled sweep must still remove a row past the retention window"
    );
  });

  // #166: the whole point is one row per crash, not one per event.
  test("two crashes with the same fingerprint show as one row with a count", async () => {
    const { cookie: crasher } = await register(server, "crash_admin_group");
    const message = "grouped crash for the admin panel";
    for (let i = 0; i < 2; i++) {
      await fetch(`${server.url}/api/client-errors`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: crasher },
        body: JSON.stringify({ message, stack: "at renderCard (Card.tsx:1:1)" }),
      });
    }

    // Both writes are fire-and-forget, so wait for both rows before reading
    // the page — the page can otherwise be read between the two landing,
    // showing a real but momentary count of 1.
    const rows = await eventually(async () => {
      const found = await server.query<{ message: string }>(
          `SELECT message FROM "${server.schema}".client_errors WHERE message = $1`,
          [message]
        );
      return found.length >= 2 ? found : null;
    }, "the crash reports to be stored");
    assert.equal(rows.length, 2, "both crash reports were never stored");

    const body = await (await get(ownerCookie)).text();
    assert.equal(
      body.split(message).length - 1,
      1,
      "the two crashes rendered as more than one row"
    );
    assert.match(body, new RegExp(`<td>${message}</td><td>2</td>`));
  });

  // #167: a crash's top frame renders next to it, resolved against a build
  // map when server/http/sourceMaps.ts has one — and this test process has none,
  // so this is exactly the fallback path: raw and unresolved, not blank and
  // not a 500.
  test("a crash's frame shows on the page, unresolved when no build map covers it", async () => {
    const message = "a crash worth locating";
    await fetch(`${server.url}/api/client-errors`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: playerCookie },
      body: JSON.stringify({
        message,
        stack: "at renderCard (https://murlan.example/_expo/static/js/web/entry-none.js:1:1)",
        platform: "web",
      }),
    });

    const rows = await eventually(async () => {
      const found = await server.query<{ message: string }>(
          `SELECT message FROM "${server.schema}".client_errors WHERE message = $1`,
          [message]
        );
      return found.length >= 1 ? found : null;
    }, "the crash reports to be stored");
    assert.equal(rows.length, 1, "the crash report was never stored");

    const body = await (await get(ownerCookie)).text();
    assert.ok(body.includes("Location"), "the crash panel never grew a Location column");
    assert.ok(
      body.includes("entry-none.js:1:1"),
      "no build map exists for this frame in tests, so its raw text must still reach the page"
    );
  });

  // #167: a .map carries the original unminified source (sourcesContent) —
  // the whole point of symbolicating in-house rather than through a third
  // party is that nothing under it ever leaves the server.
  test("a .map path is never served, with or without a session", async () => {
    for (const cookie of [undefined, playerCookie, ownerCookie]) {
      const res = await fetch(
        `${server.url}/_expo/static/js/web/entry-anything.js.map`,
        { headers: cookie ? { cookie } : {} }
      );
      assert.equal(res.status, 404);
    }
  });
  test("text a player wrote reaches the page escaped, never as markup", async () => {
    const hostile = `<img src=x onerror=1> "'&`;
    await server.query(
      `INSERT INTO "${server.schema}".client_errors (message, fingerprint, occurred_at) VALUES ($1, md5($1), now())`,
      [`crash ${hostile}`]
    );
    await server.query(
      `INSERT INTO "${server.schema}".bug_reports (user_id, description)
       SELECT id, $1 FROM "${server.schema}".users WHERE username = 'a_player'`,
      [`report ${hostile}`]
    );

    const body = await (await get(ownerCookie)).text();
    const escaped = "&lt;img src=x onerror=1&gt; &quot;&#39;&amp;";
    assert.ok(body.includes(`crash ${escaped}`), "the crash message is missing or unescaped");
    assert.ok(body.includes(`report ${escaped}`), "the bug report is missing or unescaped");
    assert.ok(!body.includes("<img src=x"), "a player's markup reached the admin page raw");
  });

  test("a player report is listed newest first, by the name it was filed against, escaped", async () => {
    const hostile = `<img src=x onerror=1> "'&`;
    const { user: reported, cookie: reportedCookie } = await register(server, "reported_gone");
    await server.query(
      `INSERT INTO "${server.schema}".player_reports (reporter_id, reported_id, reported_username, reason, details, created_at)
       SELECT id, $1, 'reported_gone', 'harassment', $2, now() - interval '1 hour'
         FROM "${server.schema}".users WHERE username = 'a_player'`,
      [reported.id, `older ${hostile}`]
    );
    await server.query(
      `INSERT INTO "${server.schema}".player_reports (reporter_id, reported_id, reported_username, reason, details)
       SELECT id, $1, 'reported_gone', 'cheating', 'newer report'
         FROM "${server.schema}".users WHERE username = 'a_player'`,
      [reported.id]
    );
    const deleted = await fetch(`${server.url}/api/users/me`, { method: "DELETE", headers: { cookie: reportedCookie } });
    assert.equal(deleted.status, 200, await deleted.text());

    const body = await (await get(ownerCookie)).text();
    const at = body.indexOf("Player reports");
    assert.ok(at >= 0, "the page has no player reports panel");
    const panel = body.slice(at, body.indexOf("<h2", at) < 0 ? undefined : body.indexOf("<h2", at));
    const newer = panel.indexOf("newer report");
    const older = panel.indexOf("older &lt;img src=x onerror=1&gt; &quot;&#39;&amp;");
    assert.ok(newer >= 0 && older >= 0, `a report is missing or unescaped: ${panel}`);
    assert.ok(newer < older, "the reports are not newest first");
    assert.ok(panel.includes("a_player"), "the reporter is not named");
    assert.ok(panel.includes("reported_gone (account deleted)"), "a report about a deleted account does not say so");
    assert.ok(!body.includes("<img src=x"), "a player's markup reached the admin page raw");
  });

  const post = (path: string, cookie?: string, body?: unknown) =>
    fetch(`${server.url}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
  const act = (id: string, action: string, cookie?: string) => post(`/admin/users/${id}/${action}`, cookie);
  const login = (username: string) => post("/api/auth/login", undefined, { username, password: "murlan-test-pw" });
  const refusedAsSuspended = async (res: Response) => {
    assert.equal(res.status, 401);
    assert.equal(((await res.json()) as { code: string }).code, "ACCOUNT_SUSPENDED");
  };
  const report = (id: string) => post(`/api/player-reports/${id}`, playerCookie, { reason: "harassment" });

  test("a suspended account is signed out, refused on every way in, and let back by Restore", async () => {
    const { user, cookie } = await register(server, "to_suspend");
    assert.equal((await report(user.id)).status, 201);
    await server.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [user.id]);
    await server.query(`INSERT INTO push_tokens (token, user_id, platform, locale) VALUES ('ExponentPushToken[sus]', $1, 'ios', 'en')`, [user.id]);
    const code = await replaceAuthCode({ userId: user.id, email: user.email!, purpose: "password_reset", ttlMs: 60_000 });
    const [session] = await server.query<{ sid: string }>(`SELECT sid FROM session WHERE sess->>'userId' = $1`, [user.id]);
    const saved = await server.query<{ sess: object; expire: string }>(`SELECT sess, expire FROM session WHERE sid = $1`, [session!.sid]);
    const socket = await reconnectWith(server, cookie);
    const told = waitFor(socket, "socket:error");
    const cut = waitFor(socket, "disconnect");
    assert.ok((await (await get(ownerCookie)).text()).includes(`action="/admin/users/${user.id}/suspend"`));

    const suspended = await act(user.id, "suspend", ownerCookie);
    assert.equal(suspended.status, 303, await suspended.text());
    assert.equal(suspended.headers.get("location"), "/admin");

    assert.equal((await told).code, "SESSION_REVOKED");
    await cut;
    assert.equal((await fetch(`${server.url}/api/auth/me`, { headers: { cookie } })).status, 401);
    await refusedAsSuspended(await login("to_suspend"));
    assert.deepEqual(await server.query(`SELECT 1 FROM session WHERE sess->>'userId' = $1`, [user.id]), [], "a refused sign-in left a session");
    await refusedAsSuspended(await post("/api/auth/reset-password", undefined, { email: user.email, code, newPassword: "another-pw-77" }));
    assert.deepEqual(await server.query(`SELECT 1 FROM push_tokens WHERE user_id = $1`, [user.id]), []);

    // A session written back by a request that was in flight when the suspension deleted it.
    await server.query(`INSERT INTO session (sid, sess, expire) VALUES ($1, $2, $3)`, [session!.sid, saved[0]!.sess, saved[0]!.expire]);
    for (const [method, path, body] of [
      ["GET", "/api/auth/me"],
      ["POST", "/api/auth/socket-ticket"],
      ["PATCH", "/api/users/me", { username: "slipped_past" }],
      ["GET", "/api/users/me/export"],
      ["POST", `/api/player-reports/${user.id}`, { reason: "other" }],
      ["DELETE", "/api/users/me"],
    ] as const) {
      await refusedAsSuspended(
        await fetch(`${server.url}${path}`, {
          method,
          headers: { cookie, "content-type": "application/json" },
          body: body && JSON.stringify(body),
        })
      );
    }
    assert.deepEqual(await openSocket(server, { cookie }), { ok: false, err: "Not authenticated" });

    const page = await (await get(ownerCookie)).text();
    assert.ok(page.includes("to_suspend (suspended)"));
    assert.ok(page.includes(`action="/admin/users/${user.id}/restore"`) && !page.includes(`action="/admin/users/${user.id}/suspend"`));
    assert.equal((await act(user.id, "restore", ownerCookie)).status, 303);
    assert.equal((await login("to_suspend")).status, 200);
  });

  test("a socket whose handshake read the account just before its suspension is cut", async (t) => {
    const { user, cookie } = await register(server, "mid_handshake");
    const getUser = userStore.getUser.bind(userStore);
    let suspended = 0;
    t.mock.method(userStore, "getUser", async (id: string) => {
      const row = await getUser(id);
      if (id === user.id && !suspended) suspended = (await act(id, "suspend", ownerCookie)).status;
      return row;
    });
    const opened = await openSocket(server, { cookie });
    assert.equal(suspended, 303, "the suspension did not land inside the handshake");
    assert.ok(opened.ok, "the handshake was refused, so nothing raced");
    assert.equal(await dropped(opened.socket), true, "the suspended account kept its socket");
  });

  test("a suspended account no report names any more is still listed, and restored from there", async () => {
    const [older, newer] = [await register(server, "unreported_a"), await register(server, "unreported_b")];
    for (const { user } of [older, newer]) assert.equal((await act(user.id, "suspend", ownerCookie)).status, 303);
    const panel = async () => {
      const body = await (await get(ownerCookie)).text();
      const at = body.indexOf("<h2>Suspended accounts</h2>");
      assert.ok(at >= 0, "the page has no suspended accounts panel");
      return body.slice(at, body.indexOf("</section>", at));
    };

    const listed = await panel();
    assert.match(listed, /<td>unreported_b<\/td><td>\d{4}-\d\d-\d\dT[^<]+<\/td>.*<td>unreported_a<\/td>/);
    assert.ok(listed.includes(`action="/admin/users/${older.user.id}/restore"`));

    assert.equal((await act(older.user.id, "restore", ownerCookie)).status, 303);
    const left = await panel();
    assert.ok(!left.includes("unreported_a") && left.includes("unreported_b"), left);
    assert.equal((await login("unreported_a")).status, 200);
  });

  test("nobody but the owner may act on an account, and an administrator's cannot be suspended", async () => {
    const { user } = await register(server, "left_alone");
    for (const action of ["suspend", "restore", "reset-name"]) {
      for (const cookie of [undefined, playerCookie]) assert.equal((await act(user.id, action, cookie)).status, 404, action);
    }
    const [owner] = await server.query<{ id: string }>(`SELECT id FROM users WHERE username = 'the_owner'`);
    assert.equal((await act(owner!.id, "suspend", ownerCookie)).status, 409);
    assert.deepEqual(
      await server.query(`SELECT username, suspended_at FROM users WHERE id = ANY($1) ORDER BY username`, [[user.id, owner!.id]]),
      [{ username: "left_alone", suspended_at: null }, { username: "the_owner", suspended_at: null }]
    );
  });

  test("Reset name replaces the name with a neutral one and leaves the account signed in", async () => {
    const { user, cookie } = await register(server, "rude_name");
    assert.equal((await report(user.id)).status, 201);
    assert.equal((await act(user.id, "reset-name", ownerCookie)).status, 303);
    const me = (await (await fetch(`${server.url}/api/auth/me`, { headers: { cookie } })).json()) as { username: string };
    assert.match(me.username, /^player_\w{8}$/);
    assert.equal(usernameProblem(me.username), null);
    assert.ok((await (await get(ownerCookie)).text()).includes(`rude_name (now ${me.username})`));
  });

});
