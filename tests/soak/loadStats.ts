// tests/soak/loadStats.ts — load-run arguments, caps and arithmetic, pure.
//
// The runner (`load-sockets.ts`) is the part that can hurt a real deployment,
// so everything that decides how hard it may push lives here where a unit
// test can refuse it: hard caps, a typed hostname confirmation for anything
// that is not this machine, and the percentile/gate maths the report stands
// on. Runbook: docs/operations/BACKEND-HARNESS.md § Load.
import { isProdHostname } from "./hostGuard.ts";

export interface LoadOptions {
  url: string | null;
  sockets: number;
  durationSec: number;
  rampPerSec: number;
  dryRun: boolean;
  gate: boolean;
}

/** The ceiling a single run may ask for, whatever the flags say. */
export const LOAD_CAPS = { sockets: 2_000, durationSec: 600, rampPerSec: 100 } as const;

/** PLAN §5.6 gates, as far as a client can see them. Server-side gates (lag, pool, CPU) are read off /metrics beside the run. */
export const LOAD_GATES = { ackP99Ms: 250, errorRate: 0.001 } as const;

export type ParsedLoad = { ok: true; options: LoadOptions } | { ok: false; error: string };

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function parseLoadArgs(argv: string[]): ParsedLoad {
  const options: LoadOptions = { url: null, sockets: 40, durationSec: 60, rampPerSec: 20, dryRun: false, gate: false };
  let stagingConfirm: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const value = () => argv[++i];
    const integer = (name: string, min: number, max: number): number | string => {
      const n = Number(value());
      return Number.isInteger(n) && n >= min && n <= max ? n : `${name} must be an integer in ${min}..${max} (the cap is the safety)`;
    };
    if (arg === "--url") options.url = value() ?? null;
    else if (arg === "--staging-confirm") stagingConfirm = value() ?? null;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--gate") options.gate = true;
    else if (arg === "--sockets" || arg === "--duration-sec" || arg === "--ramp-per-sec") {
      const cap = arg === "--sockets" ? LOAD_CAPS.sockets : arg === "--duration-sec" ? LOAD_CAPS.durationSec : LOAD_CAPS.rampPerSec;
      const parsed = integer(arg, arg === "--sockets" ? 4 : 1, cap);
      if (typeof parsed === "string") return { ok: false, error: parsed };
      if (arg === "--sockets") options.sockets = parsed;
      else if (arg === "--duration-sec") options.durationSec = parsed;
      else options.rampPerSec = parsed;
    } else return { ok: false, error: `unknown argument: ${arg}` };
  }
  if (options.sockets % 4 !== 0) {
    return { ok: false, error: "--sockets must be a multiple of 4: tables seat four, a remainder idles and inflates the number" };
  }
  if (!options.url) return options.dryRun ? { ok: true, options } : { ok: false, error: "--url is required (or --dry-run to print the plan)" };
  let url: URL;
  try {
    url = new URL(options.url);
  } catch {
    return { ok: false, error: `--url is not a URL: ${options.url}` };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, error: "--url must be http(s)" };
  if (url.username || url.password) return { ok: false, error: "--url must not carry credentials" };
  options.url = url.toString().replace(/\/$/, "");
  // Production is refused outright, typed confirmation or not: the
  // confirmation catches a wrong paste, it does not authorise load
  // against live players (hostGuard.ts).
  if (isProdHostname(url.hostname)) {
    return {
      ok: false,
      error: `${url.hostname} names production; this harness registers accounts and plays tables, so it refuses production outright`,
    };
  }
  if (!LOCAL_HOSTS.has(url.hostname) && stagingConfirm !== url.hostname) {
    return {
      ok: false,
      error: `${url.hostname} is not this machine: re-run with --staging-confirm ${url.hostname} to say, in so many words, that this load is wanted there`,
    };
  }
  return { ok: true, options };
}

export interface LatencySummary {
  count: number;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  max: number | null;
}

/** Nearest-rank percentile; null on no samples, so an empty run cannot report a fast one. */
export function percentile(samples: readonly number[], p: number): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1]!;
}

export function summarizeLatencies(samples: readonly number[]): LatencySummary {
  return {
    count: samples.length,
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
    p99: percentile(samples, 99),
    max: samples.length ? Math.max(...samples) : null,
  };
}

export interface LoadReport {
  socketsRequested: number;
  socketsConnected: number;
  /** Tables the run asked for: sockets / 4. */
  tablesRequested: number;
  /** Tables whose room was created, every seat joined, and start was emitted. */
  tablesStarted: number;
  /** Tables where every seat actually received game:state — started is not playing. */
  tablesPlaying: number;
  /** Playing tables with at least one acknowledged move during the hold. */
  tablesWithMoves: number;
  /** Rounds observed to finish (game:round_over on a table's host seat). */
  roundsCompleted: number;
  movesAcked: number;
  errors: Record<string, number>;
  ackMs: LatencySummary;
  connectMs: LatencySummary;
}

export function errorRate(report: LoadReport): number {
  const errors = Object.values(report.errors).reduce((sum, n) => sum + n, 0);
  const attempts = report.movesAcked + errors;
  return attempts === 0 ? 1 : errors / attempts;
}

/**
 * The client-visible gates. A run that connected nothing or acked nothing
 * fails here rather than passing vacuously: zero samples is the harness
 * saying it measured nothing.
 */
export function gateVerdict(report: LoadReport): { ok: boolean; failures: string[] } {
  const failures: string[] = [];
  if (report.socketsConnected < report.socketsRequested) {
    failures.push(`connected ${report.socketsConnected}/${report.socketsRequested} sockets`);
  }
  // Sockets connected is not tables playing: a run whose rooms never dealt,
  // or dealt and then stalled, measured idle connections and called it
  // capacity. Every requested table must be playing, every playing table
  // must have moved, and at least one round must have been seen to finish —
  // the round-over/rematch path is part of what a held table does.
  if (report.tablesPlaying < report.tablesRequested) {
    failures.push(`only ${report.tablesPlaying}/${report.tablesRequested} tables actually playing (every seat dealt in)`);
  }
  if (report.tablesWithMoves < report.tablesPlaying) {
    failures.push(`only ${report.tablesWithMoves}/${report.tablesPlaying} playing tables acked a move; the rest stalled`);
  }
  if (report.roundsCompleted === 0) {
    failures.push("no round completed; round-over was never observed, so tables never proved they play through");
  }
  if (report.movesAcked === 0) failures.push("no move was acknowledged; nothing was measured");
  // A timed-out ack leaves no latency sample, so the p99 gate is blind to
  // exactly the slowest answers; timeouts fail in their own right, not
  // diluted into the error rate.
  const timeouts = Object.entries(report.errors)
    .filter(([kind]) => kind.endsWith("-timeout") || kind.endsWith("-unanswered") || kind.endsWith("-deadline"))
    .reduce((sum, [, n]) => sum + n, 0);
  if (timeouts > 0) failures.push(`${timeouts} operation(s) timed out (see errors); a server that stops answering is not holding the load`);
  // A seat dropped mid-hold is load the instance did not hold, however many
  // moves the survivors acked: counted only in the error rate, one
  // disconnect in a long run dilutes below the threshold and the run
  // publishes a ceiling the server already shed. Reconnection is off in
  // the harness, so a disconnect is final for that seat. Fail in its own
  // right, like a timeout; the harness's own shutdown close is not counted
  // as one (load-sockets.ts suppresses it while closing).
  const disconnects = report.errors["socket-disconnected"] ?? 0;
  if (disconnects > 0) {
    failures.push(`${disconnects} socket(s) disconnected mid-run; a seat the server drops is load it did not hold, whatever the error rate says`);
  }
  if (report.ackMs.p99 !== null && report.ackMs.p99 >= LOAD_GATES.ackP99Ms) {
    failures.push(`move-ack p99 ${report.ackMs.p99.toFixed(1)}ms >= ${LOAD_GATES.ackP99Ms}ms`);
  }
  const rate = errorRate(report);
  if (rate >= LOAD_GATES.errorRate) failures.push(`error rate ${(rate * 100).toFixed(3)}% >= ${LOAD_GATES.errorRate * 100}%`);
  return { ok: failures.length === 0, failures };
}

export function planLine(options: LoadOptions): string {
  const tables = options.sockets / 4;
  const rampSec = Math.ceil(options.sockets / options.rampPerSec);
  return `${options.sockets} sockets = ${tables} tables against ${options.url ?? "(no url)"}, ` +
    `ramp ${options.rampPerSec}/s (~${rampSec}s), hold ${options.durationSec}s, ` +
    `caps ${LOAD_CAPS.sockets} sockets/${LOAD_CAPS.durationSec}s`;
}
