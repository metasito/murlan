// tests/integration/retentionBatches.test.ts — a backlog larger than one batch is cleared by one
// sweep, a batch per statement.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { ACCOUNT_DELETION_RETENTION_DAYS, sweepRetention, deleteInBatches } from "../../server/game/retention.ts";
import { ERROR_GROUP_RETENTION_DAYS } from "../../server/http/serverErrors.ts";
import { CLIENT_ERROR_RETENTION_DAYS } from "../../server/http/clientErrors.ts";
import { USAGE_RETENTION_DAYS } from "../../server/shared/usage.ts";
import { BUG_REPORT_RETENTION_DAYS } from "../../server/http/bugReports.ts";
import { PLAYER_REPORT_RETENTION_DAYS } from "../../server/store/playerReports.ts";
import { db } from "../../server/store/db.ts";
import { logger } from "../../server/shared/logger.ts";
import { clientErrors } from "../../shared/schema.ts";
import { eq } from "drizzle-orm";

const BACKLOG = 12_001;

describe("retention sweep batches", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;

  before(async () => {
    server = await startTestServer();
  });

  after(async () => {
    await server.stop();
  });

  const count = async (name: string) =>
    Number((await server.query("SELECT count(*) AS n FROM client_errors WHERE message = $1", [name]))[0].n);

  test(`${BACKLOG} aged rows are gone after one sweep, and a fresh one stays`, async () => {
    await server.query(
      `INSERT INTO client_errors (message, fingerprint, occurred_at)
       SELECT 'retention.backlog', 'f', now() - make_interval(days => $1) FROM generate_series(1, $2)`,
      [CLIENT_ERROR_RETENTION_DAYS + 1, BACKLOG]
    );
    await server.query(`INSERT INTO client_errors (message, fingerprint) VALUES ('retention.fresh', 'f')`);
    assert.equal(await count("retention.backlog"), BACKLOG);

    await sweepRetention();

    assert.equal(await count("retention.backlog"), 0);
    assert.equal(await count("retention.fresh"), 1);
  });

  test("expired sessions are pruned by the sweep and live ones stay", async () => {
    await server.query(
      `INSERT INTO session (sid, sess, expire) VALUES
         ('retention-expired', '{}', now() - interval '1 day'),
         ('retention-live', '{}', now() + interval '1 day')
       ON CONFLICT (sid) DO UPDATE SET expire = EXCLUDED.expire`
    );
    await sweepRetention();
    const rows = await server.query<{ sid: string }>(
      "SELECT sid FROM session WHERE sid IN ('retention-expired', 'retention-live')"
    );
    assert.deepEqual(rows.map((r) => r.sid), ["retention-live"]);
    await server.query("DELETE FROM session WHERE sid = 'retention-live'");
  });

  test("one call deletes at most batch × maxBatches rows, and the next call takes the rest", async () => {
    await server.query(
      `INSERT INTO client_errors (message, fingerprint) SELECT 'retention.capped', 'f' FROM generate_series(1, 350)`
    );
    const capped = eq(clientErrors.message, "retention.capped");

    assert.equal(await deleteInBatches(clientErrors, capped, 100, 3), 300, "three batches of 100, then the cap");
    assert.equal(await count("retention.capped"), 50, "what the cap left is still there");
    assert.equal(await deleteInBatches(clientErrors, capped, 100, 3), 50, "a short batch ends the loop");
    assert.equal(await count("retention.capped"), 0);
  });

  test("aged client errors, usage counts, bug reports and player reports are pruned by the sweep, and fresh ones stay", async () => {
    const [{ id: reporter }] = await server.query<{ id: string }>(
      `INSERT INTO users (username, password, friend_code) VALUES ('retention_reporter', 'x', 'RETBUG') RETURNING id`
    );
    const aged = (days: number) => `now() - make_interval(days => ${days + 1})`;
    await server.query(
      `INSERT INTO client_errors (message, fingerprint, occurred_at) VALUES ('retention-aged', md5('retention-aged'), ${aged(CLIENT_ERROR_RETENTION_DAYS)}), ('retention-fresh', md5('retention-fresh'), now())`
    );
    await server.query(
      `INSERT INTO bug_reports (user_id, description, created_at) VALUES ($1, 'retention-aged', ${aged(BUG_REPORT_RETENTION_DAYS)}), ($1, 'retention-fresh', now())`,
      [reporter]
    );
    await server.query(
      `INSERT INTO player_reports (reporter_id, reported_username, reason, created_at) VALUES ($1, 'retention-aged', 'cheating', ${aged(PLAYER_REPORT_RETENTION_DAYS)}), ($1, 'retention-fresh', 'cheating', now())`,
      [reporter]
    );

    await server.query(
      `INSERT INTO usage_daily VALUES (${aged(USAGE_RETENTION_DAYS)}, 'retention-aged', 1, 1), (now(), 'retention-fresh', 1, 1)`
    );

    await server.query(
      `INSERT INTO error_group_users (fingerprint, user_id, count, last_seen) VALUES ('retention-aged', $1, 1, ${aged(ERROR_GROUP_RETENTION_DAYS)}), ('retention-fresh', $1, 1, now())`,
      [reporter]
    );

    await sweepRetention();

    const left = async (table: string, column: string) =>
      (await server.query<{ v: string }>(`SELECT ${column} AS v FROM ${table} WHERE ${column} LIKE 'retention-%'`)).map((r) => r.v);
    assert.deepEqual(await left("client_errors", "message"), ["retention-fresh"]);
    assert.deepEqual(await left("usage_daily", "name"), ["retention-fresh"]);
    assert.deepEqual(await left("error_group_users", "fingerprint"), ["retention-fresh"]);
    assert.deepEqual(await left("bug_reports", "description"), ["retention-fresh"]);
    assert.deepEqual(await left("player_reports", "reported_username"), ["retention-fresh"]);
  });

  test("a table that cannot be pruned is reported by name, and the rest are still swept", async (t) => {
    t.mock.method(db(), "execute", async () => {
      throw new Error("canceling statement due to statement timeout");
    });
    const error = t.mock.method(logger, "error", () => undefined);

    await sweepRetention();

    assert.deepEqual(
      error.mock.calls.map((c) => (c.arguments[0] as unknown as { table: string }).table).sort(),
      [
        "account_deletions", "active_games", "auth_tokens", "bug_reports", "client_errors", "error_group_users", "error_groups",
        "player_reports", "rooms", "round_replays", "session", "socket_ticket_nonces", "usage_daily",
      ]
    );
  });

  test("a deletion record is pruned once no backup can predate it", async () => {
    await server.query(
      `INSERT INTO account_deletions VALUES
       ('00000000-0000-4000-8000-000000000001', now() - make_interval(days => $1)), ('00000000-0000-4000-8000-000000000002', now() - make_interval(days => $2))`,
      [ACCOUNT_DELETION_RETENTION_DAYS + 1, ACCOUNT_DELETION_RETENTION_DAYS - 1]
    );
    await sweepRetention();
    const rows = await server.query<{ user_id: string }>("SELECT user_id FROM account_deletions");
    assert.deepEqual(rows.map((r) => r.user_id), ["00000000-0000-4000-8000-000000000002"]);
  });

  test("expired socket-ticket nonces are pruned by the sweep", async () => {
    await server.query(
      `INSERT INTO socket_ticket_nonces (nonce, expires_at) VALUES
       ('retention-expired', now() - interval '1 hour'), ('retention-live', now() + interval '1 hour'),
       ('retention-just-expired', now() - interval '1 second')`
    );

    await sweepRetention();

    const rows = await server.query<{ nonce: string }>(
      "SELECT nonce FROM socket_ticket_nonces WHERE nonce LIKE 'retention-%'"
    );
    assert.deepEqual(
      rows.map((r) => r.nonce).sort(),
      ["retention-just-expired", "retention-live"],
      "a nonce is kept a ticket's lifetime past its expiry"
    );
  });
});
