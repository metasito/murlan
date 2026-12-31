import { Counter, Gauge, Histogram } from "@prometheus-io/client";
import { pgConnectionHeadroom, poolMeters } from "../store/pool.ts";
import { eventLoopDelayMs } from "./eventLoop.ts";
import { now } from "../http/clock.ts";
import { activeGames, pendingResultsHeld, userSocketMap } from "../game/gameRoom.ts";
import { coalescedWrites } from "../game/roomWriteChain.ts";
import { telemetryRowsDropped } from "./telemetryBatch.ts";
import { argon2QueueDepth, argon2ShedTotal } from "../http/passwordHash.ts";
import { rejoinCode } from "../socket/rejoinFailure.ts";
import { runningCommitSha } from "../http/buildInfo.ts";

// How the release workflow asks which build is serving, without an admin account.
new Gauge({
  name: "murlan_build_info",
  help: "Always 1; the label is the running commit",
  labelNames: ["commit"],
  collect() {
    this.set({ commit: runningCommitSha() }, 1);
  },
});

new Gauge({
  name: "event_loop_lag_p99_seconds",
  help: "The event loop's delay at the 99th percentile over the last few seconds",
  collect() {
    this.set(eventLoopDelayMs(99) / 1_000);
  },
});

for (const [state, help] of [
  ["total", "Connections a Postgres pool holds"],
  ["idle", "Connections a Postgres pool holds and nobody is using"],
  ["waiting", "Requests queued for a connection from a Postgres pool"],
] as const) {
  new Gauge({
    name: `pg_pool_${state}`,
    help,
    labelNames: ["pool"],
    collect() {
      this.reset();
      for (const meter of poolMeters()) this.set({ pool: meter.pool }, meter[state]);
    },
  });
}

new Gauge({
  name: "pg_connection_headroom",
  help: "Postgres connections left once every instance seen holds its full share; NaN before the first check",
  collect() {
    this.set(pgConnectionHeadroom() ?? Number.NaN);
  },
});

export const redisReconnects = new Counter({
  name: "redis_reconnects_total",
  help: "Attempts to reconnect a Redis connection, by what the connection is for",
  labelNames: ["use"],
});

export const stateAcksMissed = new Counter({
  name: "state_acks_missed_total",
  help: "game:state sends a socket did not acknowledge in time",
});

export const clusterMessages = new Counter({
  name: "cluster_messages_total",
  help: "Messages this instance put on Redis for other instances, by channel: the adapter's (bar its heartbeats) or an instance inbox",
  labelNames: ["channel"],
});

type Stream = "adapter" | "inbox";
const STREAMS: readonly Stream[] = ["adapter", "inbox"];
/** Past this with nothing read, the last lag describes nothing current and is reported as 0. */
const STREAM_LAG_STALE_MS = 30_000;
const lastRead = new Map<Stream, { lagMs: number; at: number }>();
const lastAnswer = new Map<Stream, number>();
const streamsSince = now();

// Both streams are always reported, read or not: a series that only appears
// after the first read makes absent() useless (it would fire on every boot
// and stay silent about a reader that never started).
new Gauge({
  name: "redis_stream_lag_seconds",
  help: "How long the last entry read from a stream had waited in it; 0 before the first read and once nothing has been read for 30 s",
  labelNames: ["stream"],
  collect() {
    this.reset();
    for (const stream of STREAMS) {
      const read = lastRead.get(stream);
      this.set({ stream }, !read || now() - read.at > STREAM_LAG_STALE_MS ? 0 : read.lagMs / 1_000);
    }
  },
});

new Gauge({
  name: "redis_stream_read_age_seconds",
  help: "How long since a stream's read loop last got an answer, entries or none (since boot before the first): only a stuck reader grows it",
  labelNames: ["stream"],
  collect() {
    this.reset();
    for (const stream of STREAMS) {
      this.set({ stream }, Math.max(0, now() - (lastAnswer.get(stream) ?? streamsSince)) / 1_000);
    }
  },
});

/** A blocking read came back, with entries or empty at its timeout. */
export function noteStreamAnswered(stream: Stream): void {
  lastAnswer.set(stream, now());
}

/** `entryId` is the entry's Redis stream id, whose first part is when Redis appended it. */
export function noteStreamRead(stream: Stream, entryId: string): void {
  const appendedAt = Number(entryId.split("-")[0]);
  if (!Number.isFinite(appendedAt)) return;
  const at = now();
  lastRead.set(stream, { lagMs: Math.max(0, at - appendedAt), at });
}

let storeInfo: Readonly<Record<string, string>> | null = null;

/** The store's last `INFO`, or null once it stops answering; its gauges read NaN until it answers again. */
export function noteStoreInfo(info: Readonly<Record<string, string>> | null): void {
  storeInfo = info;
}

for (const [field, name, help] of [
  ["used_memory", "store_used_memory_bytes", "Memory the key-value store holds"],
  ["maxmemory", "store_maxmemory_bytes", "The key-value store's memory limit; 0 is none"],
  ["evicted_keys", "store_evicted_keys", "Keys the key-value store evicted since it started; any is state lost"],
  ["blocked_clients", "store_blocked_clients", "Connections waiting in a blocking read on the key-value store"],
  ["rejected_connections", "store_rejected_connections", "Connections the key-value store refused since it started"],
] as const) {
  new Gauge({
    name,
    help,
    collect() {
      this.set(Number(storeInfo?.[field] ?? Number.NaN));
    },
  });
}

new Gauge({
  name: "store_info",
  help: "1, labelled with the key-value store's engine, version and eviction policy from its last INFO",
  labelNames: ["engine", "version", "maxmemory_policy"],
  collect() {
    this.reset();
    if (!storeInfo) return;
    const engine = storeInfo.server_name ?? "unknown";
    const version = storeInfo[`${engine}_version`] ?? storeInfo.redis_version ?? "unknown";
    this.set({ engine, version, maxmemory_policy: storeInfo.maxmemory_policy ?? "unknown" }, 1);
  },
});

export const retentionSweepsSkipped = new Counter({
  name: "retention_sweeps_skipped_total",
  help: "Retention sweeps this instance skipped because a peer held the leader lock",
});

export const retentionSweepLockFailures = new Counter({
  name: "retention_sweep_lock_failures_total",
  help: "Retention sweeps that could not take the leader lock because the database did not answer",
});

export const sessionsPruned = new Counter({
  name: "sessions_pruned_total",
  help: "Expired session rows the retention sweep deleted",
});

export const presenceSweepsFailed = new Counter({
  name: "presence_sweeps_failed_total",
  help: "Sweeps of a dead instance that failed part-way or outright, each retried on the next beat",
});

export const storeMisconfigured = new Counter({
  name: "store_misconfigured_total",
  help: "Checks that found the key-value store unlike deploy/runtime.json's, by what differed",
  labelNames: ["reason"],
});
// Seeded at zero for every reason server/store/storeInfo.ts can raise: a
// labelled counter has no series until its first increment, and increase()
// over a series born at 1 reads as no increase — the misconfigured alert
// could never fire on the first, only, offence. The zeroes also make
// absent(store_misconfigured_total) mean the metric is really gone.
for (const reason of ["engine", "major", "maxmemory_policy"]) storeMisconfigured.inc({ reason }, 0);

new Gauge({
  name: "round_results_pending",
  help: "Finished rounds whose result has not yet landed in the database, across the tables this instance owns",
  collect() {
    this.set(pendingResultsHeld().count);
  },
});

new Gauge({
  name: "round_results_pending_age_seconds",
  help: "How long the oldest unlanded round result has waited; 0 when none is pending",
  collect() {
    const { oldestFinishedAt } = pendingResultsHeld();
    this.set(oldestFinishedAt === null ? 0 : Math.max(0, now() - oldestFinishedAt) / 1_000);
  },
});

/** A counter whose total another module already keeps: each scrape adds what grew since the last. */
function mirror(name: string, help: string, total: () => number): void {
  let reported = 0;
  new Counter({
    name,
    help,
    collect() {
      const current = total();
      this.inc(current - reported);
      reported = current;
    },
  });
}

new Gauge({
  name: "tables_live",
  help: "Tables this instance holds in memory",
  collect() {
    this.set(activeGames.size);
  },
});

new Gauge({
  name: "sockets_connected",
  help: "Accounts with a socket on this instance, which holds one socket per account",
  collect() {
    this.set(userSocketMap.size);
  },
});

const socketCloses = new Counter({
  name: "socket_closes_total",
  help: "Sockets closed on this instance, by Socket.IO's reason; a reason it never named before is `other`",
  labelNames: ["reason"],
});

/** Socket.IO's own reasons, verbatim: https://socket.io/docs/v4/server-socket-instance/#disconnect */
const CLOSE_REASONS: ReadonlySet<string> = new Set([
  "transport error",
  "transport close",
  "forced close",
  "ping timeout",
  "parse error",
  "server shutting down",
  "forced server close",
  "client namespace disconnect",
  "server namespace disconnect",
]);

export function countSocketClose(reason: string): void {
  socketCloses.inc({ reason: CLOSE_REASONS.has(reason) ? reason : "other" });
}

const rejoins = new Counter({
  name: "rejoins_total",
  help: "Seats taken back at a dealt table, by game:rejoin or room:join, as OK, and game:rejoin refusals by the code the client was told; a client retries, so one return can count more than once",
  labelNames: ["code"],
});

/** `OK` for a rejoin the table accepted, otherwise the refusal's code. */
export function countRejoin(code: string): void {
  rejoins.inc({ code: code === "OK" ? code : rejoinCode(code) });
}

export const gracesExpired = new Counter({
  name: "graces_expired_total",
  help: "Graces that ran out with their player not back at the table, by which grace; seat_bot_takeovers_total counts the seats a bot then played",
  labelNames: ["grace"],
});

export const seatBotTakeovers = new Counter({
  name: "seat_bot_takeovers_total",
  help: "Seats handed to a bot: a grace that ran out, or a player who left",
});

export const afkMoves = new Counter({
  name: "afk_moves_total",
  help: "Moves the server made for a player whose turn ran out, by whether it was a move or the exchange",
  labelNames: ["move"],
});

export const tableTakeovers = new Counter({
  name: "table_takeovers_total",
  help: "Tables this instance restored from active_games: one nobody held, one a peer handed off, or one a sweep resumed",
});

export const tableActionSeconds = new Histogram({
  name: "table_action_seconds",
  help: "From a table action reaching the router to its outcome, forwarding and takeover included, by kind",
  labelNames: ["kind"],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 4],
});

new Gauge({
  name: "argon2_queue_depth",
  help: "Password derivations waiting for a hashing thread on this instance",
  collect() {
    this.set(argon2QueueDepth());
  },
});

mirror("argon2_shed_total", "Password derivations refused at the queue bound on this instance", argon2ShedTotal);
mirror("coalesced_writes_total", "Table snapshots replaced by a newer one before they were written", coalescedWrites);
mirror(
  "telemetry_rows_dropped_total",
  "Diagnostic rows lost: pushed out of a full queue, refused by the database, or for a deleted account",
  telemetryRowsDropped
);
