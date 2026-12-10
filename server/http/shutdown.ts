import type { Server as HttpServer } from "node:http";
import type { SocketServer as SocketIOServer } from "../socket/socketTypes.ts";
import runtime from "../../deploy/runtime.json" with { type: "json" };
import { logger } from "../shared/logger.ts";
import { closeDatabase, QUERY_TIMEOUT_MS } from "../store/db.ts";
import { beginShutdown, isShuttingDown } from "../game/gameRoom.ts";
import { closeRedis } from "../store/redis.ts";
import { stopInbox } from "../store/instanceInbox.ts";
import { closeTableOwners } from "../store/tableOwners.ts";
import { closePresence, leavePresence, quiescePresence } from "../store/presence.ts";
import { cancelRevocationRetries } from "../socket/socketRegistry.ts";
import { closeOwnership, forgetOwnerRecords } from "../game/gameOwnership.ts";
import type { TableRuntime } from "../game/tableRuntime.ts";
import { settleInFlight } from "../shared/inFlight.ts";
import { flushTelemetry } from "../shared/telemetryBatch.ts";
import { within } from "../shared/within.ts";
import { stopHealth } from "./health.ts";
import { now } from "./clock.ts";
import { DRAINING_SPREAD_MS } from "../../lib/reconnectDelay.ts";

/**
 * How long the host waits between SIGTERM and SIGKILL. The whole sequence
 * below has to finish inside that window; a budget longer than it buys
 * nothing, because the platform kills the process first.
 */
export const PLATFORM_GRACE_MS = runtime.sigtermGraceMs;

/**
 * The drain has to outlast one query's own timeout. A client stuck on a query
 * is not returned to the pool until `QUERY_TIMEOUT_MS` aborts it, so a shorter
 * window would report writes abandoned a moment before they land.
 */
export const DRAIN_TIMEOUT_MS = QUERY_TIMEOUT_MS + 800;

/** How long a departing player's seat has to reach the instance that owns their table, and the presence writes started with it to land. */
const SETTLE_IN_FLIGHT_MS = 1_500;

/**
 * The most each step of `shutdown` may take, in the order they run. Every step
 * is bounded by its entry, so their sum is the longest a shutdown can take.
 */
export const SHUTDOWN_BUDGET = {
  /** Every table at once (`tableHandOff.ts`). */
  handOff: 2_000,
  drainNotice: 250,
  leavePresence: 50,
  ioClose: 500,
  settleInFlight: SETTLE_IN_FLIGHT_MS,
  stopTables: 250,
  flushTelemetry: 200,
  ownerRecords: 250,
  tableOwners: 250,
  drain: DRAIN_TIMEOUT_MS,
  poolEnd: 200,
  closeOwnership: 250,
} as const;

const SHUTDOWN_STEPS_MS = Object.values(SHUTDOWN_BUDGET).reduce((sum, ms) => sum + ms, 0);

/**
 * Last resort. Strictly after every step, so the ordinary path always reaches
 * exit(0) first, and strictly inside PLATFORM_GRACE_MS, so it can fire at all.
 */
export const FORCED_EXIT_MS = SHUTDOWN_STEPS_MS + 250;

/** Uniform over [0, DRAINING_SPREAD_MS), one draw per socket. */
export function drainingReconnectAfterMs(random: () => number = Math.random): number {
  return Math.floor(random() * DRAINING_SPREAD_MS);
}

/**
 * Tells every socket here when to come back, once the intents it already sent have their answers
 * (one held by a table's hand-off is answered by the new owner), and waits for the notice to
 * leave: `io.close()` drops whatever a socket has not yet written.
 */
async function drainNotice(io: Pick<SocketIOServer, "sockets">, budgetMs: number): Promise<void> {
  const deadline = now() + budgetMs;
  const sockets = [...io.sockets.sockets.values()];
  await within(budgetMs * 0.8, Promise.allSettled(sockets.map((s) => (s.data as { intentQueue?: Promise<unknown> } | undefined)?.intentQueue)));
  for (const socket of sockets) socket.emit("server:draining", { reconnectAfterMs: drainingReconnectAfterMs() });
  const unsent = () => sockets.some((s) => ((s.conn as unknown as { writeBuffer?: unknown[] }).writeBuffer?.length ?? 0) > 0);
  while (unsent() && now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
}

export interface ShutdownDeps {
  io: Pick<SocketIOServer, "close" | "sockets">;
  server: Pick<HttpServer, "listening" | "close">;
  tables: Pick<TableRuntime, "handOffTables" | "stopTables">;
  /** Defaults to `process.exit`. Injected so a test can observe the code. */
  exit?: (code: number) => void;
}

/**
 * Graceful shutdown for the production run path: hand every table to a live peer, tell every
 * websocket when to reconnect, disconnect them, stop the http server, close the pool, exit 0.
 *
 * socket.io 4's `io.close()` does three things — it disconnects every socket,
 * closes the engine, and then calls `close()` on the http server it is
 * attached to, resolving only once that server's callback fires. So the http
 * server is closed by that one call and must not be closed a second time,
 * which would yield ERR_SERVER_NOT_RUNNING.
 */
export async function shutdown(
  signal: string,
  { io, server, tables, exit = (code) => process.exit(code) }: ShutdownDeps
): Promise<void> {
  if (isShuttingDown()) return;
  beginShutdown();
  quiescePresence();
  logger.info({ signal }, "Graceful shutdown initiated");

  const forceExit = setTimeout(() => {
    logger.error("Forced shutdown after timeout");
    exit(1);
  }, FORCED_EXIT_MS);
  // The watchdog must not be the thing keeping the process alive. The project
  // types setTimeout as React Native's, which returns a bare number.
  (forceExit as unknown as { unref?: () => void }).unref?.();

  try {
    try {
      await within(SHUTDOWN_BUDGET.handOff, tables.handOffTables(SHUTDOWN_BUDGET.handOff));
      await within(SHUTDOWN_BUDGET.drainNotice, drainNotice(io, SHUTDOWN_BUDGET.drainNotice));
    } finally {
      // Before `io.close()`, which closes every socket before the adapter that would leave otherwise:
      // each departure from here on is a peer's sweep to report, after the reconnect spread.
      await within(SHUTDOWN_BUDGET.leavePresence, leavePresence());
    }
    // Closes the adapter too, which ends its read loop before Redis goes below.
    await within(
      SHUTDOWN_BUDGET.ioClose,
      (async () => {
        await io.close();
        // Only reachable if `io` was never attached to this server.
        if (server.listening) {
          await new Promise<void>((resolve) => server.close(() => resolve()));
        }
      })()
    );
    await settleInFlight(SHUTDOWN_BUDGET.settleInFlight);
    await within(SHUTDOWN_BUDGET.stopTables, tables.stopTables());
    await within(SHUTDOWN_BUDGET.flushTelemetry, flushTelemetry());
    cancelRevocationRetries();
    stopHealth();
    await within(SHUTDOWN_BUDGET.ownerRecords, Promise.all([stopInbox(), forgetOwnerRecords()]));
    await closeTableOwners(SHUTDOWN_BUDGET.tableOwners);
    closePresence();
    closeRedis();
    // Disconnecting the sockets above starts writes — updateLastSeen, the
    // lobby teardown — that only the drain inside closeDatabase waits for.
    const { ended } = await closeDatabase({ drainMs: SHUTDOWN_BUDGET.drain });
    await within(SHUTDOWN_BUDGET.poolEnd, ended);
    // After the drain, never before: the locks go with this connection, and a
    // table write still in flight once they are gone lands over the row of
    // whichever instance restored the table meanwhile.
    await within(SHUTDOWN_BUDGET.closeOwnership, closeOwnership());
    logger.info("Server shut down cleanly");
    exit(0);
  } catch (err) {
    logger.fatal({ err }, "Graceful shutdown failed");
    exit(1);
  } finally {
    clearTimeout(forceExit);
  }
}
