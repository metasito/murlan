// tests/server/retentionLeaderLock.test.ts — every instance runs the retention timer, so
// exactly one of them may run the deletes: the one holding the advisory lock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "@prometheus-io/client";
import { sweepRetention, withRetentionLock, type RetentionLockClient } from "../../server/game/retention.ts";
import { closeDatabase, openDatabase, pool } from "../../server/store/db.ts";
import { scraped } from "../helpers/scrape.ts";

const lockFailures = async () =>
  (await register.getSingleMetric("retention_sweep_lock_failures_total")?.get())?.values[0]?.value ?? 0;

/** Postgres' session advisory lock, as far as the sweep reads it: one holder, freed when its session ends. */
function fakePostgres() {
  let holder: object | null = null;
  const clients: (RetentionLockClient & { releasedWith: unknown[]; queries: string[] })[] = [];
  const connect = async () => {
    const self = {};
    const client = {
      releasedWith: [] as unknown[],
      queries: [] as string[],
      async query(sql: string, _params?: unknown[]) {
        client.queries.push(sql);
        if (/pg_try_advisory_lock/.test(sql)) {
          if (holder !== null && holder !== self) return { rows: [{ locked: false }] };
          holder = self;
          return { rows: [{ locked: true }] };
        }
        if (/pg_advisory_unlock/.test(sql)) {
          const released = holder === self;
          if (released) holder = null;
          return { rows: [{ released }] };
        }
        throw new Error(`unexpected query: ${sql}`);
      },
      release(err?: unknown) {
        client.releasedWith.push(err);
        // A client released with an error is destroyed, ending its session and its locks.
        if (err !== undefined && holder === self) holder = null;
      },
    };
    clients.push(client);
    return client;
  };
  return { connect, clients, held: () => holder !== null };
}

test("exactly one of two instances sweeping at once runs the deletes", async () => {
  const pg = fakePostgres();
  const skipped = await scraped("retention_sweeps_skipped_total");
  let runs = 0;
  let releaseRun!: () => void;
  const first = withRetentionLock(pg.connect, async () => {
    runs++;
    await new Promise<void>((resolve) => (releaseRun = resolve));
  });
  // Let the first take the lock and start.
  await new Promise((resolve) => setImmediate(resolve));
  const second = await withRetentionLock(pg.connect, async () => {
    runs++;
  });
  assert.equal(second, "skipped");
  assert.deepEqual(pg.clients[1]!.releasedWith, [undefined], "the skipped sweep kept its pooled connection");
  assert.equal((await scraped("retention_sweeps_skipped_total")) - skipped, 1);
  assert.equal(runs, 1, "the second instance deleted too");
  releaseRun();
  assert.equal(await first, "ran");
  assert.equal(pg.held(), false, "the lock outlived the sweep");
});

test("a sweep after the holder finished runs: the lock is given back, not kept", async () => {
  const pg = fakePostgres();
  assert.equal(await withRetentionLock(pg.connect, async () => {}), "ran");
  assert.equal(await withRetentionLock(pg.connect, async () => {}), "ran");
});

test("the lock is released when the sweep throws, and the error still surfaces", async () => {
  const pg = fakePostgres();
  await assert.rejects(
    withRetentionLock(pg.connect, async () => {
      throw new Error("boom");
    }),
    /boom/
  );
  assert.equal(pg.held(), false);
  assert.equal(await withRetentionLock(pg.connect, async () => {}), "ran");
});

test("a client whose unlock fails is destroyed, so its session cannot hold the lock from the pool", async () => {
  const pg = fakePostgres();
  const connect = async () => {
    const client = await pg.connect();
    const query = client.query.bind(client);
    client.query = async (sql: string, params?: unknown[]) => {
      if (/pg_advisory_unlock/.test(sql)) throw new Error("connection lost");
      return query(sql, params);
    };
    return client;
  };
  assert.equal(await withRetentionLock(connect, async () => {}), "ran");
  assert.ok(pg.clients[0]!.releasedWith[0] instanceof Error, "the client went back to the pool still holding the lock");
  assert.equal(pg.held(), false, "a later sweep would skip forever");
});

test("a database that cannot hand out the lock is counted, not read as a peer holding it", async () => {
  const before = await lockFailures();
  // Connect itself fails: the database is down.
  await assert.rejects(
    withRetentionLock(async () => { throw new Error("ECONNREFUSED"); }, async () => {}),
    /ECONNREFUSED/
  );
  // The lock query fails on a handed-out client.
  const pg = fakePostgres();
  const connect = async () => {
    const client = await pg.connect();
    client.query = async () => { throw new Error("connection lost"); };
    return client;
  };
  await assert.rejects(withRetentionLock(connect, async () => {}), /connection lost/);
  assert.equal(await lockFailures(), before + 2);
  assert.ok(pg.clients[0]!.releasedWith[0] instanceof Error, "the client whose query failed was not destroyed");
  // A peer holding the lock is a skip, not a failure: no further count.
  const holder = withRetentionLock(pg.connect, async () => {
    assert.equal(await withRetentionLock(pg.connect, async () => {}), "skipped");
  });
  await holder;
  assert.equal(await lockFailures(), before + 2);
});

test("a sweep that finds the database down is skipped, and does not throw into the timer that runs it", async (t) => {
  openDatabase();
  t.after(async () => void (await closeDatabase()));
  t.mock.method(pool(), "connect", async () => {
    throw new Error("ECONNREFUSED");
  });
  assert.equal(await sweepRetention(), "skipped");
});
