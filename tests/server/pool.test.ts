// tests/server/pool.test.ts — pg emits `error` on a checked-out client when its backend dies, and
// an `error` event nobody listens for exits the process.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { types } from "pg";
import {
  applicationName,
  checkConnectionBudget,
  connectionsPerInstance,
  createClient,
  createPool,
  parseUtcTimestamp,
  pgConnectionHeadroom,
  startupOptions,
} from "../../server/store/pool.ts";

class FakeClient extends EventEmitter {
  _queryable = true;
  connection = { stream: { unref() {}, ref() {} } };
  connect(cb: (err?: Error) => void) {
    setImmediate(() => cb());
  }
  end(cb?: () => void) {
    cb?.();
    return Promise.resolve();
  }
  ref() {}
  unref() {}
}

const terminated = () => new Error("terminating connection due to administrator command");

test("a checked-out client's error is handled, not thrown", async () => {
  const pool = createPool("app", { Client: FakeClient as never, max: 1 });
  const client = await pool.connect();
  assert.equal(client.listenerCount("error"), 1, "createPool left the checked-out client with no error listener");
  assert.doesNotThrow(() => client.emit("error", terminated()));
  client.release(terminated());
  await pool.end();
});

test("an idle client's error is handled, not thrown", async () => {
  const pool = createPool("app", { Client: FakeClient as never, max: 1 });
  const client = await pool.connect();
  client.release();
  assert.equal(pool.idleCount, 1, "the fake client was not returned idle, so this tests nothing");
  assert.doesNotThrow(() => client.emit("error", terminated()));
  assert.equal(pool.totalCount, 0, "the pool kept a client whose backend died");
  await pool.end();
});

test("createClient hands every error to the caller's handler", () => {
  const seen: Error[] = [];
  const client = createClient("ownership", (err) => seen.push(err));
  assert.doesNotThrow(() => client.emit("error", terminated()));
  assert.equal(seen.length, 1);
});

function fakeDatabase(maxConnections: number, sessions: Record<string, number>) {
  return {
    query: async (text: string) =>
      /SHOW max_connections/.test(text)
        ? { rows: [{ max_connections: String(maxConnections) }] }
        : { rows: Object.entries(sessions).map(([name, n]) => ({ name, sessions: n })) },
  } as never;
}

test("headroom goes negative when the instances seen need more connections than Postgres allows", async () => {
  const instances = 3;
  const need = instances * connectionsPerInstance() + 10;
  const seen = { [applicationName("ownership")]: instances, [applicationName("app")]: 12 };

  assert.equal(await checkConnectionBudget(fakeDatabase(need - 1, seen), true), -1);
  assert.equal(pgConnectionHeadroom(), -1);
  assert.equal(await checkConnectionBudget(fakeDatabase(need + 5, seen), true), 5);
  assert.equal(pgConnectionHeadroom(), 5);
});

test("an instance whose ownership client has not connected yet counts itself beside the others", async () => {
  const perInstance = connectionsPerInstance();
  const others = { [applicationName("ownership")]: 3 };
  assert.equal(await checkConnectionBudget(fakeDatabase(75, others), false), 75 - 10 - 4 * perInstance);
  assert.equal(await checkConnectionBudget(fakeDatabase(100, {}), false), 100 - 10 - perInstance);
});

test("every profile pins its session timezone to UTC, beside its transaction bound", () => {
  for (const profile of ["app", "ownership", "admin", "ddl", "health"] as const) {
    assert.match(startupOptions(profile), /(^| )-c timezone=UTC( |$)/, `${profile} connects in the host's timezone`);
  }
  assert.match(startupOptions("app"), /-c transaction_timeout=15000/);
  assert.match(startupOptions("admin"), /-c transaction_timeout=35000/);
});

test("the timezone pin joins a URL's own options instead of replacing them", async () => {
  const before = process.env.DATABASE_URL;
  try {
    process.env.DATABASE_URL = "postgres://u:p@host/murlan?options=-c%20search_path%3Dscoped";
    const scoped = createPool("app", { Client: FakeClient as never, max: 1 });
    const scopedOptions = (scoped as unknown as { options: { connectionString: string } }).options;
    assert.match(scopedOptions.connectionString, /search_path%3Dscoped/, "the URL's search_path was lost");
    assert.match(scopedOptions.connectionString, /timezone=UTC/, "the pin did not join the URL's options");
    await scoped.end();

    process.env.DATABASE_URL = "postgres://u:p@host/murlan";
    const plain = createPool("health", { Client: FakeClient as never, max: 1 });
    const plainOptions = (plain as unknown as { options: { options: string } }).options;
    assert.match(plainOptions.options, /-c timezone=UTC/);
    await plain.end();
  } finally {
    if (before === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = before;
  }
});

test("a timestamp without timezone reads back as the UTC instant it was written as, on any host", () => {
  const before = process.env.TZ;
  process.env.TZ = "Europe/Rome";
  try {
    const written = "2026-06-01 12:00:00.123";
    assert.equal((parseUtcTimestamp(written) as Date).valueOf(), Date.UTC(2026, 5, 1, 12, 0, 0, 123));
    // The parser pg actually applies to OID 1114, not just the exported helper.
    assert.equal(types.getTypeParser(1114)(written).valueOf(), Date.UTC(2026, 5, 1, 12, 0, 0, 123));
    assert.equal(parseUtcTimestamp("infinity"), Infinity);
    // Date.UTC maps years 0-99 onto 1900-1999; the stored year is the year.
    assert.equal((parseUtcTimestamp("0099-06-01 12:00:00") as Date).getUTCFullYear(), 99);
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("with a repeated options parameter the pin joins the one pg reads: the last", async () => {
  const before = process.env.DATABASE_URL;
  try {
    process.env.DATABASE_URL =
      "postgres://u:p@h/db?options=-c%20timezone%3DEurope%2FRome&options=-c%20search_path%3Dscoped";
    const pool = createPool("app", { Client: FakeClient as never, max: 1 });
    const { connectionString } = (pool as unknown as { options: { connectionString: string } }).options;
    // pg-connection-string keeps the last options value whole, so a pin joined
    // to the first would never reach the session.
    assert.match(connectionString, /options=-c%20search_path%3Dscoped%20-c%20timezone=UTC/);
    await pool.end();
  } finally {
    if (before === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = before;
  }
});

test("the connection budget counts the app pool ceiling that runs, not the deployed default", async () => {
  assert.equal(connectionsPerInstance(4), connectionsPerInstance() - 6);
  const others = { [applicationName("ownership")]: 3 };
  assert.equal(
    await checkConnectionBudget(fakeDatabase(75, others), false, 4),
    75 - 10 - 4 * connectionsPerInstance(4)
  );
});
