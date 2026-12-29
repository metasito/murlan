// tests/integration/schemaConcurrency.test.ts — every instance of a deploy applies migrations/ at
// once, on its own connection, and every one of them must start. What a database may hold and still
// be served is here too.
import { test } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { dropSchema, hasDatabase, scopedDatabaseUrl, skipMessage } from "../helpers/testServer.ts";
import { ensureSchema, openDdlClient } from "../../server/store/migrate.ts";
import { DatabaseNotOpenError, pool } from "../../server/store/db.ts";

const baseUrl = process.env.DATABASE_URL ?? "";

async function inFreshSchema(
  run: (sql: pg.Client) => Promise<void>,
  url = (schema: string) => scopedDatabaseUrl(baseUrl, schema)
): Promise<void> {
  const schema = `test_ddl_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await admin.query(`SET search_path = "${schema}"`);
  process.env.DATABASE_URL = url(schema);
  try {
    await run(admin);
  } finally {
    process.env.DATABASE_URL = baseUrl;
    await admin.end();
    await dropSchema(baseUrl, schema);
  }
}

const migrations = readMigrationFiles({ migrationsFolder: "migrations" });

async function recorded(sql: pg.Client): Promise<number> {
  const { rows } = await sql.query<{ n: number }>('SELECT count(*)::int AS n FROM "__drizzle_migrations"');
  return rows[0].n;
}

for (const boots of [2, 4]) {
  test(`${boots} concurrent boots on an empty database all start, and each migration runs once`, async (t) => {
    if (!hasDatabase()) return t.skip(skipMessage());
    await inFreshSchema(async (sql) => {
      const results = await Promise.allSettled(Array.from({ length: boots }, () => ensureSchema()));
      assert.deepEqual(
        results.flatMap((r) => (r.status === "rejected" ? [String(r.reason)] : [])),
        [],
        "a boot failed against a peer's DDL"
      );
      assert.equal(await recorded(sql), migrations.length);
    });
  });
}

test("a database ahead of this build boots, and one missing an older migration is refused", async (t) => {
  if (!hasDatabase()) return t.skip(skipMessage());
  await inFreshSchema(async (sql) => {
    await ensureSchema();
    await sql.query(`INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES ('a-later-release', $1)`, [Date.now() * 2]);
    await ensureSchema();
    await sql.query(`DELETE FROM "__drizzle_migrations" WHERE hash = $1`, [migrations[0].hash]);
    await assert.rejects(ensureSchema(), /does not match migrations/);
  });
});

test("migrations run on a connection of their own, with no statement or query timeout", async (t) => {
  if (!hasDatabase()) return t.skip(skipMessage());
  const withDefaultTimeout = (schema: string) =>
    scopedDatabaseUrl(baseUrl, schema).replace("search_path%3D", "statement_timeout%3D50%20-c%20search_path%3D");
  await inFreshSchema(async () => {
    assert.throws(() => pool(), DatabaseNotOpenError, "this process opened the app pool, so this proves nothing");
    await ensureSchema();

    const ddl = await openDdlClient();
    try {
      const setting = async (name: string) => (await ddl.query(`SHOW ${name}`)).rows[0][name];
      assert.equal(await setting("statement_timeout"), "0");
      assert.equal(await setting("lock_timeout"), "3s");
      const { query_timeout } = (ddl as unknown as { connectionParameters: { query_timeout: unknown } })
        .connectionParameters;
      assert.ok(!query_timeout, `the client times out its own queries at ${String(query_timeout)}ms`);
    } finally {
      await ddl.end();
    }
  }, withDefaultTimeout);
});
