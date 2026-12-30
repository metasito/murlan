import pg from "pg";
import type { Server as HttpServer } from "node:http";
import type { Express } from "express";
import type { Server as SocketIOServer } from "socket.io";
import type { TableRuntime } from "../../server/game/tableRuntime.ts";
import { createApp } from "../../server/app.ts";
import { closeDatabase, db as appDb, pool as appPool, type Database } from "../../server/store/db.ts";
import { closeRedis, redisReady } from "../../server/store/redis.ts";
import { closeTableOwners } from "../../server/store/tableOwners.ts";
import { stopInbox } from "../../server/store/instanceInbox.ts";
import { closePresence } from "../../server/store/presence.ts";
import { cancelRevocationRetries } from "../../server/socket/socketRegistry.ts";
import { stopHealth } from "../../server/http/health.ts";
import { dropKeyspace } from "./redisKeys.ts";
import { closeOwnership } from "../../server/game/gameOwnership.ts";
import { flushTelemetry } from "../../server/shared/telemetryBatch.ts";
import { installClock, type Clock } from "../../server/http/clock.ts";
import { clear as clearTimer, pendingKeys, TIMER_KINDS } from "../../server/game/gameTimers.ts";
import { __resetShutdown, isShuttingDown } from "../../server/game/gameRoom.ts";
import { settleInFlight } from "../../server/shared/inFlight.ts";

/**
 * `node --test` runs as many test files at once as there are cores, and every
 * integration file boots its own app with its own Pool. The number that has to
 * fit inside Postgres' `max_connections` is therefore files-in-flight times
 * this, not this — the deployed default of 10 overruns a stock 100 on any
 * ordinary machine and surfaces as `Connection terminated unexpectedly` from
 * whichever suite happened to be starting.
 */
process.env.MURLAN_PG_POOL_MAX ??= "4";

/**
 * `/api/auth/register` allows 100 per IP in production, which is still
 * only about thirty-five tables — a suite reaches it and every later
 * registration comes back 429 with nothing tying it to the cap.
 */
process.env.MURLAN_AUTH_RATE_LIMIT ??= "200";

/**
 * The per-username-and-address login limiter (#41) defaults to 10 in production. A test
 * proving it trips has to make that many failed attempts against one
 * account first; lowered here so that loop stays short. Safe to lower: it's
 * keyed per-username and skips successful logins, so no other test in the
 * suite — each using its own throwaway account — comes anywhere near it.
 */
process.env.MURLAN_LOGIN_USERNAME_RATE_LIMIT ??= "5";

/**
 * request-password-reset's per-email limiter (#862) defaults to 5 in
 * production, same reasoning as MURLAN_LOGIN_USERNAME_RATE_LIMIT above: a
 * test proving it trips needs that many requests against one address first.
 */
process.env.MURLAN_PASSWORD_RESET_REQUEST_RATE_LIMIT ??= "5";

/**
 * change-password's per-account limiter (#892) defaults to 10 in production,
 * same reasoning as MURLAN_LOGIN_USERNAME_RATE_LIMIT above.
 */
process.env.MURLAN_CHANGE_PASSWORD_RATE_LIMIT ??= "5";

/**
 * The per-address limiter on verification mail already defaults to 5 in production —
 * set here anyway, so a test never depends on that default staying where it is.
 */
process.env.MURLAN_VERIFICATION_MAIL_RATE_LIMIT ??= "5";

/** One address asks for 20 mails an hour in production; a suite registers more accounts than that from its one. */
process.env.MURLAN_MAIL_RATE_LIMIT ??= "1000";

/**
 * The retention sweep (#895) shares startSweeper's 5-minute interval. A test
 * that ages a fixture row and asserts it survives a write is asserting
 * against that same background timer — a tick landing between the fixture
 * and the assertion would fail it for a reason that has nothing to do with
 * the write path. Set far longer than any single suite runs, so the sweep
 * only ever runs when a test calls sweepRetention() itself.
 */
process.env.MURLAN_SWEEP_INTERVAL_MS ??= String(24 * 60 * 60 * 1000);

/**
 * Production pauses 1.2s before a bot moves, which is about twenty pauses per
 * round played out. A suite wanting a different pace sets its own before
 * importing this — tests/integration/spectator.test.ts does.
 */
process.env.MURLAN_BOT_MOVE_DELAY_MS ??= "20";

/**
 * Long enough that the server is never the side that closes an idle
 * connection, however late a loaded runner fires the timers.
 */
export const KEEP_ALIVE_MS = 120_000;
const SETTLE_IN_FLIGHT_MS = 5_000;
/** Node requires `headersTimeout` to outlast `keepAliveTimeout`. */
const HEADERS_TIMEOUT_MS = 130_000;

export function hasDatabase(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.REDIS_URL);
}

/**
 * Integration tests need a real Postgres and Redis. Someone checking out the
 * repo without them must still be able to run `npm test`, so integration
 * suites should skip (via this message) rather than fail. CI gate fails a run
 * that skips one (RULES.md 53).
 */
export function skipMessage(): string {
  return process.env.DATABASE_URL
    ? "REDIS_URL not set — skipping integration tests (unit tests still run)"
    : "DATABASE_URL not set — skipping integration tests (unit tests still run)";
}

export interface TestServer {
  url: string;
  port: number;
  schema: string;
  /** The Express app createApp() built, for a suite that walks its router. */
  app: Express;
  /** The live handles, for a suite that drives shutdown itself. */
  io: SocketIOServer;
  rt: TableRuntime;
  httpServer: HttpServer;
  /** The idle limit `createApp()` gave the server, before this helper lengthened it. */
  deployedKeepAliveMs: number;
  /** The app's own database handle, on its own pool; unusable after `stop()`. */
  db: Database;
  /** Raw SQL on the app's pool, for fixtures and assertions; unusable after `stop()`. */
  query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<R[]>;
  stop(): Promise<void>;
}

/** DATABASE_URL pointed at `schema`, its connections named after it so `dropSchema` can end them. */
export function scopedDatabaseUrl(baseUrl: string, schema: string): string {
  return `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}options=-c%20search_path%3D${schema}&application_name=${schema}`;
}

export async function dropSchema(baseUrl: string, schema: string): Promise<void> {
  // Unscoped, and after the app's pool has ended: the schema it drops is that pool's whole search_path.
  const cleanup = new pg.Pool({ connectionString: baseUrl });
  try {
    // A SIGKILLed server's backend runs on until its query ends, holding locks the DROP needs:
    // the two deadlock (40P01), and Postgres may abort the DROP.
    await cleanup.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1", [schema]);
    await cleanup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await cleanup.end();
  }
}

export interface StartTestServerOptions {
  /**
   * Test-only escape hatch so a test can force a failure *after* the Postgres
   * schema has been created, to prove startTestServer()'s cleanup-on-failure
   * path actually runs (see tests/integration/testServerCleanup.test.ts). Not
   * part of the documented public contract — real callers never pass this.
   */
  failAfterSchemaCreate?: boolean;
  /** Installed process-wide before the app is built, restored by `stop()`. */
  clock?: Clock;
}

/**
 * Boots the real Express + Socket.io app against a throwaway Postgres schema
 * so tests never touch development data. This creates the empty schema and
 * points `DATABASE_URL` at it; the tables inside it are created by the app's
 * own `ensureSchema()` during `createApp()`, exactly as they are in production.
 *
 * The schema is dropped on stop() — or, if anything after CREATE SCHEMA
 * throws, dropped and `DATABASE_URL` restored before rethrowing, so a failed
 * boot never leaks a schema or leaves the env var pointed at a connection
 * string that no longer resolves to anything valid.
 */
export async function startTestServer(
  opts: StartTestServerOptions = {}
): Promise<TestServer> {
  if (isShuttingDown()) throw new Error("startTestServer: this process is shutting down (a test that called beginShutdown() must call __resetShutdown() after)");
  const schema = `test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const baseUrl = process.env.DATABASE_URL!;
  // Before the app exists: the schema this creates is the one the app is then pointed at.
  const admin = new pg.Pool({ connectionString: baseUrl });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await admin.end();
  const restoreClock = opts.clock ? installClock(opts.clock) : () => {};

  try {
    const scopedUrl = scopedDatabaseUrl(baseUrl, schema);
    process.env.DATABASE_URL = scopedUrl;
    process.env.PORT = "0";
    process.env.SESSION_COOKIE_SECRET ??= "test-cookie-secret-not-for-production";
    process.env.SOCKET_TICKET_SECRET ??= "test-ticket-secret-not-for-production";
    process.env.RATE_LIMIT_SECRET ??= "test-rate-limit-secret-not-for-production";

    if (opts.failAfterSchemaCreate) {
      throw new Error("forced failure after CREATE SCHEMA");
    }

    // app.ts, not index.ts: index.ts listens on the real PORT and installs
    // SIGTERM/SIGINT handlers as a side effect of being imported.
    const { app, server, io, rt } = await createApp();
    const db = appDb();
    const pool = appPool();
    const deployedKeepAliveMs = server.keepAliveTimeout;
    server.keepAliveTimeout = KEEP_ALIVE_MS;
    // Node refuses to read headers for longer than it will hold the socket.
    server.headersTimeout = HEADERS_TIMEOUT_MS;
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    // A broadcast published before the adapter's first read is never read.
    await redisReady();

    return {
      url: `http://127.0.0.1:${port}`,
      port,
      schema,
      app,
      io,
      rt,
      httpServer: server,
      deployedKeepAliveMs,
      db,
      async query<R>(sql: string, params?: unknown[]) {
        return (await pool.query(sql, params)).rows as R[];
      },
      async stop() {
        try {
          // Not awaited here: it closes the http server too, and that only
          // finishes once the connections below are dropped.
          const ioClosed = io.close();
          const closed = new Promise<void>((resolve) => server.close(() => resolve()));
          // `close()` waits out every open connection, and a response body
          // nobody read leaves one open but not idle — so not
          // closeIdleConnections(). Teardown is past the last assertion; the
          // fire-and-forget writes that outlive it are the pool's, below.
          server.closeAllConnections();
          await closed;
          await ioClosed;
          // Handlers io.close() started still read presence and the pool; both close below.
          await settleInFlight(SETTLE_IN_FLIGHT_MS);
          // After the http server: closeDatabase drains the fire-and-forget
          // writes still landing from the requests and disconnects above.
          await flushTelemetry();
          await (await closeDatabase()).ended;
          cancelRevocationRetries();
          stopHealth();
          await stopInbox();
          await closeTableOwners(SETTLE_IN_FLIGHT_MS);
          closePresence();
          closeRedis();
          // The room-ownership client is a second connection, held open for
          // the life of the process exactly as the pool is.
          await closeOwnership();
        } finally {
          // First, so a step above that threw cannot leave them armed: closing the sockets arms the
          // disconnect grace of every seat they held, and that timer is ref'd, so left armed it
          // holds the process open for the grace's whole length.
          for (const kind of TIMER_KINDS) for (const key of pendingKeys(kind)) clearTimer(kind, key);
          __resetShutdown();
          // Always run, even if closing the server/pool above threw: a
          // failed shutdown must not also leak the schema or leave
          // DATABASE_URL pointed at the throwaway connection string.
          restoreClock();
          try {
            await dropKeyspace(scopedUrl);
            await dropSchema(baseUrl, schema);
          } finally {
            process.env.DATABASE_URL = baseUrl;
          }
        }
      },
    };
  } catch (err) {
    // Nothing was returned to the caller, so there is no stop() to call —
    // this is the only chance to undo the CREATE SCHEMA above and the
    // DATABASE_URL mutation.
    await (await closeDatabase()).ended;
    cancelRevocationRetries();
    stopHealth();
    await stopInbox();
    await closeTableOwners(SETTLE_IN_FLIGHT_MS);
    closePresence();
    closeRedis();
    restoreClock();
    process.env.DATABASE_URL = baseUrl;
    try {
      await dropSchema(baseUrl, schema);
    } catch (cleanupErr) {
      // Best-effort: don't let a cleanup failure mask the original error
      // that made startTestServer() fail in the first place.
      console.error(
        `startTestServer: failed to drop schema "${schema}" after startup error`,
        cleanupErr
      );
    }
    throw err;
  }
}
