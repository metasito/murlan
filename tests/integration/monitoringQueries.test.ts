// tests/integration/monitoringQueries.test.ts — every SQL panel of the Grafana dashboards runs
// against the current schema as Grafana's read-only login, and that login reads no secret.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { pool } from "../../server/store/db.ts";
import { dashboards } from "../../infra/monitoring/dashboards.mjs";

describe("the Grafana dashboards' queries", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  let role: string;
  before(async () => {
    server = await startTestServer();
    role = `grafana_ro_${server.schema}`;
    const sql = readFileSync("infra/monitoring/grafana-role.sql", "utf8")
      .replaceAll("grafana_ro", role)
      .replaceAll("SCHEMA public", `SCHEMA "${server.schema}"`);
    await server.query(sql);
    await server.query(`GRANT USAGE ON SCHEMA "${server.schema}" TO ${role}`);
  });
  after(async () => {
    if (!server) return;
    await server.query(`DROP OWNED BY ${role}; DROP ROLE ${role}`);
    await server.stop();
  });

  async function asGrafana(run: (query: (sql: string) => Promise<unknown>) => Promise<void>): Promise<void> {
    const client = await pool().connect();
    try {
      await client.query(`SET ROLE ${role}`);
      await run((sql) => client.query(sql));
    } finally {
      await client.query("RESET ROLE");
      client.release();
    }
  }

  test("each one runs", async () => {
    const queries: { title: string; rawSql: string }[] = dashboards({ coolify: "http://coolify", at: () => "http://at" }).flatMap(
      (d: { panels: { title: string; targets?: { rawSql?: string }[] }[] }) =>
        d.panels.flatMap((p) => (p.targets ?? []).flatMap((t) => (t.rawSql ? [{ title: p.title, rawSql: t.rawSql }] : [])))
    );
    assert.ok(queries.length > 15, `only ${queries.length} SQL panels found`);
    await asGrafana(async (query) => {
      for (const { title, rawSql } of queries) {
        // Grafana's macro for the chosen period.
        await assert.doesNotReject(query(rawSql.replace(/\$__timeFilter\([^)]*\)/g, "true")), title);
      }
    });
  });

  test("passwords, tokens, addresses and cards are refused", async () => {
    await asGrafana(async (query) => {
      for (const sql of [
        "SELECT password FROM users",
        "SELECT email FROM users",
        "SELECT apple_refresh_token FROM users",
        "SELECT token_hash FROM auth_tokens",
        "SELECT token FROM push_tokens",
        "SELECT game_state FROM active_games",
        "SELECT sess FROM session",
      ]) {
        await assert.rejects(query(sql), /permission denied/, sql);
      }
    });
  });
});
