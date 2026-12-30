// tests/soak/load-sockets.ts — how many sockets one instance actually holds.
//
// Legal-move bots in tables of four against a server this script did not
// start: register, mint a ticket, connect (that path is timed too), then play
// until the duration ends, timing every move ack. The number it exists to
// replace is the assumed 500 sockets/instance; a run publishes its own
// ceiling or it publishes nothing.
//
//   npm run load:sockets -- --dry-run --sockets 500
//   npm run load:sockets -- --url http://127.0.0.1:5000 --sockets 500 --duration-sec 120 --gate
//   npm run load:sockets -- --url https://staging.example --staging-confirm staging.example …
//
// Caps, the typed-hostname confirmation, the production refusal and the
// gates live in loadStats.ts. Auth rate limits are part of the measurement:
// registrations the limiter sheds are counted as errors, not retried around.
// A table counts as playing only when every seat was dealt in, every playing
// table must ack a move, and a round must be seen to finish (the bots vote
// the rematch, so tables keep playing through round-over instead of
// stalling on it): connected sockets that never play are not capacity.
// Every step carries a deadline — register, ticket, connect, room create,
// join, deal, move ack, the ramp and the table-start phase as wholes — so a
// hung server fails the run in bounded time instead of hanging the harness.
// Runbook, including the server-side gates to read beside a run:
// docs/operations/BACKEND-HARNESS.md § Load.
import type { PackedGameState, WireRoomState } from "../../shared/protocol.ts";
import { connect, emitAck, legalMove, register, ticket, waitFor, type AnySocket } from "./blackBox.ts";
import {
  gateVerdict,
  parseLoadArgs,
  planLine,
  summarizeLatencies,
  type LoadOptions,
  type LoadReport,
} from "./loadStats.ts";

const CONNECT_TIMEOUT_MS = 10_000;
const ACK_TIMEOUT_MS = 3_000;
const POLL_MS = 20;
/** Tables started at once: serial starts would spend the hold dealing, all-at-once is a spike the ramp never asked for. */
const TABLE_START_CONCURRENCY = 25;
/** The whole table-start phase, however many tables: past this the run is measuring its own setup. */
const TABLE_START_DEADLINE_MS = 120_000;
/** Slack past the nominal ramp before unopened sockets are counted as a ramp deadline miss. */
const RAMP_SLACK_MS = 60_000;

interface Table {
  seats: Seat[];
  movesAcked: number;
  lastVoteAt: number;
}

interface Seat {
  socket: AnySocket;
  state: PackedGameState | null;
  awaitingAck: boolean;
  table: Table | null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface RunState {
  errors: Record<string, number>;
  connectMs: number[];
  closing: boolean;
}

const count = (errors: Record<string, number>, kind: string, by = 1) => {
  errors[kind] = (errors[kind] ?? 0) + by;
};

async function openSeat(url: string, run: RunState): Promise<Seat | null> {
  const started = performance.now();
  try {
    const { cookie } = await register(url, "load", CONNECT_TIMEOUT_MS);
    const socket = await connect(url, await ticket(url, cookie, CONNECT_TIMEOUT_MS), CONNECT_TIMEOUT_MS);
    if (!socket) {
      count(run.errors, "connect-refused");
      return null;
    }
    run.connectMs.push(performance.now() - started);
    const seat: Seat = { socket, state: null, awaitingAck: false, table: null };
    socket.on("game:state", ((state: PackedGameState) => { seat.state = state; }) as never);
    // A seat the server drops mid-hold is load it did not hold, and the
    // gate fails on any of them (loadStats.ts), not just the error rate;
    // the harness's own shutdown close is not one.
    socket.on("disconnect", (() => { if (!run.closing) count(run.errors, "socket-disconnected"); }) as never);
    return seat;
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    const kind = message.includes("429")
      ? "register-shed"
      : err instanceof Error && err.name === "TimeoutError"
        ? "register-timeout"
        : "register-failed";
    count(run.errors, kind);
    return null;
  }
}

/**
 * One table, proven playing or counted why not: room created, every guest's
 * join answered for that room, start emitted, and every seat dealt a
 * game:state. Anything less is not a table the instance is holding.
 */
async function startTable(
  table: Table,
  errors: Record<string, number>
): Promise<{ started: boolean; playing: boolean }> {
  const [host, ...guests] = table.seats as [Seat, ...Seat[]];
  const roomPromise = waitFor<WireRoomState>(host.socket, "room:state", CONNECT_TIMEOUT_MS);
  host.socket.emit("room:create" as never, { gameMode: "free_for_all", maxPlayers: 4 } as never);
  const room = await roomPromise;
  if (!room) {
    count(errors, "room-create-unanswered");
    return { started: false, playing: false };
  }
  const joinWaits = guests.map((guest) => waitFor<WireRoomState>(guest.socket, "room:state", CONNECT_TIMEOUT_MS));
  for (const guest of guests) guest.socket.emit("room:join" as never, { code: room.code } as never);
  const joins = await Promise.all(joinWaits);
  if (joins.some((joined) => !joined || joined.roomId !== room.roomId)) {
    count(errors, "join-unanswered");
    return { started: false, playing: false };
  }
  const stateWaits = table.seats.map((seat) => waitFor<PackedGameState>(seat.socket, "game:state", CONNECT_TIMEOUT_MS));
  host.socket.emit("room:start" as never);
  const states = await Promise.all(stateWaits);
  if (states.some((state) => !state)) {
    count(errors, "state-unanswered");
    return { started: true, playing: false };
  }
  return { started: true, playing: true };
}

async function run(options: LoadOptions): Promise<LoadReport> {
  const url = options.url!;
  const state: RunState = { errors: {}, connectMs: [], closing: false };
  const { errors } = state;
  const ackMs: number[] = [];
  let movesAcked = 0;
  let roundsCompleted = 0;

  const seats: Seat[] = [];
  try {
    const batch = Math.max(1, Math.floor(options.rampPerSec / 4));
    const rampDeadline = Date.now() + Math.ceil(options.sockets / options.rampPerSec) * 1_000 + RAMP_SLACK_MS;
    for (let opened = 0; opened < options.sockets; opened += batch) {
      if (Date.now() > rampDeadline) {
        count(errors, "ramp-deadline", options.sockets - opened);
        break;
      }
      const wave = await Promise.all(
        Array.from({ length: Math.min(batch, options.sockets - opened) }, () => openSeat(url, state))
      );
      seats.push(...wave.filter((s): s is Seat => s !== null));
      if (opened + batch < options.sockets) await sleep(250);
    }

    const tables: Table[] = [];
    for (let i = 0; i + 4 <= seats.length; i += 4) {
      const table: Table = { seats: seats.slice(i, i + 4), movesAcked: 0, lastVoteAt: 0 };
      for (const seat of table.seats) seat.table = table;
      // Round-over is observed once per table, on the host seat; the
      // rematch vote itself is driven from the play loop, which can
      // re-vote if a vote was shed.
      table.seats[0]!.socket.on("game:round_over", (() => { roundsCompleted += 1; }) as never);
      tables.push(table);
    }

    let tablesStarted = 0;
    let tablesPlaying = 0;
    const startDeadline = Date.now() + TABLE_START_DEADLINE_MS;
    for (let i = 0; i < tables.length; i += TABLE_START_CONCURRENCY) {
      const chunk = tables.slice(i, i + TABLE_START_CONCURRENCY);
      if (Date.now() > startDeadline) {
        count(errors, "table-start-deadline", tables.length - i);
        break;
      }
      const results = await Promise.all(chunk.map((table) => startTable(table, errors)));
      tablesStarted += results.filter((r) => r.started).length;
      tablesPlaying += results.filter((r) => r.playing).length;
    }

    const deadline = Date.now() + options.durationSec * 1_000;
    while (Date.now() < deadline) {
      for (const table of tables) {
        // A finished round deals again only on a unanimous rematch vote;
        // without it every table stalls at its first round-over and the
        // rest of the hold measures idle sockets. Re-vote at most once a
        // second per table, so a shed vote is retried and a dealt round
        // (state no longer roundOver) stops the voting.
        if (table.seats.every((seat) => seat.state?.roundOver) && Date.now() - table.lastVoteAt >= 1_000) {
          table.lastVoteAt = Date.now();
          for (const seat of table.seats) {
            if (seat.socket.connected) seat.socket.emit("game:rematch_vote" as never, { wants: true } as never);
          }
        }
      }
      for (const seat of seats) {
        if (!seat.state || seat.awaitingAck || !seat.socket.connected) continue;
        const move = legalMove(seat.state);
        if (!move) continue;
        seat.awaitingAck = true;
        const sentAt = performance.now();
        void emitAck(seat.socket, move.event, move.payload, ACK_TIMEOUT_MS).then((reply) => {
          seat.awaitingAck = false;
          if (reply?.ok === true) {
            movesAcked += 1;
            if (seat.table) seat.table.movesAcked += 1;
            ackMs.push(performance.now() - sentAt);
          } else {
            count(errors, reply === null ? "ack-timeout" : `ack-refused:${reply.code ?? "?"}`);
          }
        });
      }
      await sleep(POLL_MS);
    }
    // Drain acks sent before the deadline for as long as an ack may take:
    // reporting early would undercount moves and lose the timeouts the
    // gate exists to catch.
    const drainDeadline = Date.now() + ACK_TIMEOUT_MS;
    while (seats.some((seat) => seat.awaitingAck) && Date.now() < drainDeadline) await sleep(POLL_MS);

    return {
      socketsRequested: options.sockets,
      socketsConnected: seats.length,
      tablesRequested: options.sockets / 4,
      tablesStarted,
      tablesPlaying,
      tablesWithMoves: tables.filter((table) => table.movesAcked > 0).length,
      roundsCompleted,
      movesAcked,
      errors,
      ackMs: summarizeLatencies(ackMs),
      connectMs: summarizeLatencies(state.connectMs),
    };
  } finally {
    state.closing = true;
    for (const seat of seats) seat.socket.close();
  }
}

async function main(): Promise<number> {
  const parsed = parseLoadArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`load-sockets: ${parsed.error}`);
    return 2;
  }
  const options = parsed.options;
  console.log(`load-sockets: ${planLine(options)}`);
  if (options.dryRun) {
    console.log("load-sockets: dry run — no socket opened, nothing measured");
    return 0;
  }
  const report = await run(options);
  console.log(JSON.stringify({ ...report, url: options.url, durationSec: options.durationSec }, null, 2));
  const verdict = gateVerdict(report);
  console.log(verdict.ok
    ? `load-sockets: client gates pass (ack p99 ${report.ackMs.p99?.toFixed(1)}ms, ${report.movesAcked} moves, ` +
      `${report.tablesPlaying}/${report.tablesRequested} tables playing, ${report.roundsCompleted} rounds completed)`
    : `load-sockets: gates FAIL — ${verdict.failures.join("; ")}`);
  return options.gate && !verdict.ok ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error("load-sockets: crashed", err);
    process.exit(1);
  }
);
