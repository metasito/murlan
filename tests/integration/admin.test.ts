// tests/integration/admin.test.ts — /admin is a new authenticated surface over
// everyone's data, not another player route.
//
// The half that matters is the refusal. A dashboard that answers the owner is
// only worth having if it answers nobody else, so both directions are driven
// here against the real server: an ordinary signed-in account must get exactly
// what a stranger gets, and neither may learn that the page exists.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import {
  startTestServer,
  hasDatabase,
  skipMessage,
  type TestServer,
} from "../helpers/testServer.ts";
import { eventually, register } from "../helpers/client.ts";
import { logger } from "../../server/shared/logger.ts";
import { SERVER_ERROR_RETENTION_DAYS } from "../../server/http/serverErrors.ts";
import { CLIENT_ERROR_RETENTION_DAYS as retentionDays } from "../../server/http/clientErrors.ts";
import { sweepRetention } from "../../server/game/retention.ts";

describe("the admin dashboard", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  let ownerCookie: string;
  let playerCookie: string;

  before(async () => {
    server = await startTestServer();

    ({ cookie: ownerCookie } = await register(server, "the_owner"));
    ({ cookie: playerCookie } = await register(server, "a_player"));

    await server.query(
      `UPDATE "${server.schema}".users SET is_admin = true WHERE username = $1`,
      ["the_owner"]
    );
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
      `INSERT INTO "${server.schema}".client_errors (message, occurred_at)
       VALUES ($1, now() - make_interval(days => $2))`,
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

  // The floor under grouping: a real crash from before this column existed
  // must not vanish into some other row just because both have no fingerprint.
  test("rows with no fingerprint are never merged into each other", async () => {
    const message = "a legacy crash with no fingerprint";
    await server.query(
      `INSERT INTO "${server.schema}".client_errors (message, occurred_at) VALUES ($1, now()), ($1, now())`,
      [message]
    );

    const body = await (await get(ownerCookie)).text();
    assert.equal(body.split(message).length - 1, 2, "two legacy rows collapsed into one group");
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
      `INSERT INTO "${server.schema}".client_errors (message, occurred_at) VALUES ($1, now())`,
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

  test("a server error becomes a row, is shown on the page and ages out", async () => {
    const rows = (message: string) =>
      server.query<{ context: { roomId?: string } }>(`SELECT context FROM "${server.schema}".server_errors WHERE message = $1`, [message]);

    logger.error({ roomId: "r-planted" }, "a planted server failure");
    const found = await eventually(async () => {
      const stored = await rows("a planted server failure");
      return stored.length > 0 ? stored : null;
    }, "the error line to be stored");
    assert.equal(found.length, 1, "the error line was never stored");
    assert.equal(found[0].context.roomId, "r-planted");

    const body = await (await get(ownerCookie)).text();
    assert.ok(body.includes("Server errors"), "the page has no server-error panel");
    assert.ok(body.includes("a planted server failure"), "the stored error is not on the page");

    await server.query(
      `INSERT INTO "${server.schema}".server_errors (level, message, occurred_at)
       VALUES (50, $1, now() - make_interval(days => $2))`,
      ["an ancient server failure", SERVER_ERROR_RETENTION_DAYS + 1]
    );
    await sweepRetention();
    assert.equal((await rows("an ancient server failure")).length, 0);
    assert.equal((await rows("a planted server failure")).length, 1);
  });

  test("a server error line naming a user stores no user id", async () => {
    const message = "a failure that names a user";
    logger.error({ userId: "u-planted", roomId: "r-keep" }, message);
    const found = await eventually(async () => {
      const stored = await server.query<{ context: Record<string, unknown> }>(
        `SELECT context FROM "${server.schema}".server_errors WHERE message = $1`,
        [message]
      );
      return stored.length > 0 ? stored : null;
    }, "the error line to be stored");
    assert.equal(found.length, 1, "the error line was never stored");
    assert.equal("userId" in found[0].context, false);
    assert.equal(found[0].context.roomId, "r-keep");
  });

  test("deleting an account leaves no server error row naming its id", async () => {
    const { user, cookie } = await register(server, "erased_logged");
    const message = "a failure logged for a soon-deleted account";
    logger.error({ accountId: user.id, err: "boom" }, message);
    const stored = await eventually(
      async () => (await server.query(`SELECT 1 FROM "${server.schema}".server_errors WHERE message = $1`, [message])).length,
      "the error line to be stored"
    );
    assert.equal(stored, 1, "the error line was never stored");
    const before = await server.query(
      `SELECT 1 FROM "${server.schema}".server_errors WHERE context::text LIKE $1`,
      [`%${user.id}%`]
    );
    assert.equal(before.length, 1, "the seeded row must name the account before it is deleted");

    const res = await fetch(`${server.url}/api/users/me`, { method: "DELETE", headers: { cookie } });
    assert.equal(res.status, 200, await res.text());

    // The purge runs after the deletion commits, without the response waiting on it.
    await eventually(
      async () =>
        (await server.query(`SELECT 1 FROM "${server.schema}".server_errors WHERE context::text LIKE $1`, [`%${user.id}%`]))
          .length === 0,
      "no server_errors row to name the deleted account"
    );
  });
});
