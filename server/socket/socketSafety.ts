import { now } from "../http/clock.ts";
import type { InboundSchemas, IntentReply } from "../../shared/protocol.ts";
import type { GameSocket as Socket } from "./socketTypes.ts";
import { z } from "zod";
import { logger } from "../shared/logger.ts";
import { refuse as refusal, type Outcome, type Refusal } from "../shared/refusal.ts";
import { track } from "../shared/inFlight.ts";

/**
 * Boundary wrapper for socket events: validate the payload, rate limit the
 * caller, and make sure a throwing handler degrades to an error emitted to
 * that one socket instead of an unhandled rejection that kills the process.
 */

interface RateWindow {
  count: number;
  resetAt: number;
  /**
   * Whether this window's refusal has already been recorded. The limiter's
   * whole point is that excess is cheap, and a log write per rejected packet
   * would hand a flooder a disk-filling primitive for free.
   */
  refusalLogged?: boolean;
}

/**
 * The one line every refusal is recorded on, wherever it was decided.
 *
 * Only ever a *parsed* payload reaches `extra`: the raw packet is
 * attacker-shaped and unbounded. Room codes are the one credential a payload
 * carries, and `server/shared/logger.ts` redacts them — `tests/server/logRedactionScan.test.ts`
 * pins that a new one cannot be added without being redacted too.
 */
function logRefusal(
  event: string,
  socket: Socket,
  code: string,
  extra: Record<string, unknown> = {}
): void {
  logger.warn({ event, userId: socket.data?.userId, code, ...extra }, "Socket event refused");
}

export interface EventOptions {
  /** Max invocations per window for this user. */
  limit: number;
  windowMs: number;
  /** The allowance this event spends, shared with every event naming it. Defaults to the event's own. */
  bucket?: string;
  /**
   * Tells the client about a refusal, wrapper-made or returned. Defaults to the
   * namespace's error event carrying the refusal's notice, when it has one; an
   * event whose client listens on a channel of its own must say so here, or its
   * refusal reaches nothing that acts on it.
   */
  refuse?: (refusal: Refusal, raw: unknown) => void;
  /** Runs at once rather than behind the socket's earlier intents, which it neither orders nor waits for. */
  unqueued?: boolean;
}

/**
 * userId -> event -> window. Deliberately keyed by *user*, not by socket:
 * nothing stops one session opening fifty websockets, and per-socket buckets
 * gave that session fifty times every limit (room:create, friend:invite, the
 * lot). The account is the thing that actually needs limiting.
 */
const userBuckets = new Map<string, Map<string, RateWindow>>();

/**
 * Expired windows are dropped on a lazy sweep rather than when a socket
 * disconnects. Releasing on disconnect would hand back a fresh allowance to
 * anyone willing to reconnect, while an unswept map would grow with every
 * account that ever connected.
 */
const SWEEP_INTERVAL_MS = 60_000;
let lastSweepAt = 0;

function sweepExpired(at: number): void {
  if (at - lastSweepAt < SWEEP_INTERVAL_MS) return;
  lastSweepAt = at;
  for (const [userId, windows] of userBuckets) {
    for (const [key, window] of windows) {
      if (window.resetAt <= at) windows.delete(key);
    }
    if (windows.size === 0) userBuckets.delete(userId);
  }
}

function bucketsFor(socket: Socket, at: number): Map<string, RateWindow> {
  const userId = socket.data?.userId as string | undefined;
  if (!userId) {
    // No authenticated identity to key on (should be unreachable — the
    // handshake middleware rejects those connections). Fall back to
    // per-socket state so the limiter still applies rather than opening up.
    return socket.data.rateBuckets ?? (socket.data.rateBuckets = new Map());
  }
  sweepExpired(at);
  let windows = userBuckets.get(userId);
  if (!windows) {
    windows = new Map();
    userBuckets.set(userId, windows);
  }
  return windows;
}

/** Test-only: drops all limiter state so cases cannot bleed into each other. */
export function __resetRateLimits(): void {
  userBuckets.clear();
  lastSweepAt = 0;
}

export function errorEventFor(event: string): "room:error" | "game:error" | "friend:error" | "socket:error" {
  const ns = event.split(":")[0];
  return ns === "room" || ns === "game" || ns === "friend" ? `${ns}:error` : "socket:error";
}

/**
 * Per-*user* fixed-window limiter: every socket a given account has open
 * shares one bucket, so opening more connections buys no extra allowance.
 */
export function allowSocketAction(
  socket: Socket,
  key: string,
  limit: number,
  windowMs: number
): boolean {
  const at = now();
  const buckets = bucketsFor(socket, at);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= at) {
    buckets.set(key, { count: 1, resetAt: at + windowMs });
    return true;
  }
  if (bucket.count >= limit) {
    if (!bucket.refusalLogged) {
      bucket.refusalLogged = true;
      logRefusal(key, socket, "RATE_LIMITED");
    }
    return false;
  }
  bucket.count += 1;
  return true;
}

/**
 * The client's name for one logical intent, the same on every retry of it. A
 * dedupe key only: the handler still judges the intent on its merits.
 */
export interface EventContext {
  intentId?: string;
}

const IntentIdSchema = z.string().min(1).max(64).optional();

function intentIdOf(raw: unknown): { ok: true; intentId?: string } | { ok: false } {
  const candidate = raw && typeof raw === "object" ? (raw as { intentId?: unknown }).intentId : undefined;
  const parsed = IntentIdSchema.safeParse(candidate);
  return parsed.success ? { ok: true, intentId: parsed.data } : { ok: false };
}

/** Runs the server's own change to a socket's seat between that socket's intents, never beside one. */
export function inTurn<T>(socket: Socket, act: () => Promise<T>): Promise<T> {
  const run = (socket.data.intentQueue ?? Promise.resolve()).then(act);
  socket.data.intentQueue = track(run.catch(() => {}));
  return run;
}

/**
 * How many of one socket's intents may wait at once. No client sends this many
 * ahead of its answers, and each one waiting holds up to `maxHttpBufferSize`.
 */
export const MAX_QUEUED_INTENTS = 32;

export function onEvent<E extends keyof InboundSchemas>(
  socket: Socket,
  event: E,
  schema: z.ZodType<z.infer<InboundSchemas[E]>> & InboundSchemas[E],
  handler: (payload: z.infer<InboundSchemas[E]>, context: EventContext) => Outcome | Promise<Outcome>,
  options: EventOptions
): void {
  // Unknown until the schema below parses it: the map types what a client should send, not what it did.
  socket.on(event, ((...args: unknown[]) => {
    // Socket.IO appends the client's acknowledgement callback as the last
    // argument when there is one, so the payload is not always args[0] alone.
    const ack = typeof args[args.length - 1] === "function"
      ? (args.pop() as (reply: IntentReply) => void)
      : undefined;
    const rawPayload = args[0];
    // Exactly once, whatever the handler does. A client that retries on
    // silence must not be answered twice, and must not be left waiting
    // because a handler threw before saying anything.
    let answered = false;
    const answer = (reply: IntentReply) => {
      if (answered) return;
      answered = true;
      ack?.(reply);
    };

    const tell =
      options.refuse ??
      ((r: Refusal) => {
        if (r.notice) socket.emit(errorEventFor(event), r.notice);
      });
    // Answered before it is told: a sink that throws must not cost the ack.
    const decline = (r: Refusal) => {
      const { ok, code } = r;
      answer({ ok, code });
      try {
        tell(r, rawPayload);
      } catch (err) {
        logger.error({ err, event, userId: socket.data?.userId, code }, "Socket refusal could not be sent");
      }
    };

    const refuseUnqueued = () => {
      try {
        decline(refusal("RATE_LIMITED"));
      } catch (err) {
        logger.error({ err, event, userId: socket.data?.userId }, "Socket refusal could not be sent");
      }
    };
    // Both checks come before the queue: a packet waiting its turn to be refused
    // is held in memory for as long as the handler ahead of it is.
    if (
      // Records its own refusal, once per window rather than per packet.
      !allowSocketAction(socket, options.bucket ?? event, options.limit, options.windowMs)
    ) {
      refuseUnqueued();
      return;
    }
    const waiting = socket.data.queuedIntents ?? 0;
    if (!options.unqueued && waiting >= MAX_QUEUED_INTENTS) {
      logRefusal(event, socket, "RATE_LIMITED", { waiting });
      refuseUnqueued();
      socket.disconnect(true);
      return;
    }

    // One socket's intents run in the order it sent them: a leave sent straight
    // after a create must not run first and find no room to leave.
    const run = (options.unqueued ? Promise.resolve() : (socket.data.intentQueue ?? Promise.resolve())).then(async () => {
      try {
        const parsed = schema.safeParse(rawPayload);
        const intent = intentIdOf(rawPayload);
        if (!parsed.success || !intent.ok) {
          logRefusal(event, socket, "INVALID_PAYLOAD");
          decline(refusal("INVALID_PAYLOAD"));
          return;
        }

        const outcome = await handler(parsed.data, { intentId: intent.intentId });
        if (outcome.ok) {
          answer({ ok: true });
          return;
        }
        logRefusal(event, socket, outcome.code, { payload: parsed.data });
        decline(outcome);
      } catch (err) {
        logger.error(
          { err, event, userId: socket.data?.userId, code: "SERVER_ERROR" },
          "Socket handler threw — contained"
        );
        decline(refusal("SERVER_ERROR"));
      }
    });
    const contained = run.catch((err: unknown) => {
      logger.error({ err, event, userId: socket.data?.userId }, "Socket refusal could not be sent");
    });
    if (options.unqueued) {
      void track(contained);
      return;
    }
    socket.data.queuedIntents = waiting + 1;
    socket.data.intentQueue = track(
      contained.finally(() => {
        socket.data.queuedIntents = (socket.data.queuedIntents ?? 1) - 1;
      })
    );
  }) as Parameters<typeof socket.on<E>>[1]);
}

/**
 * Answers an event nothing is registered for, which is a client newer than
 * this server. Must be installed before the connection handler's first
 * `await`, with the handlers it defers to.
 */
export function answerUnknownEvents(socket: Socket): void {
  socket.onAny((event: string, ...args: unknown[]) => {
    if (socket.eventNames().includes(event)) return;
    const ack = args[args.length - 1];
    if (typeof ack === "function") ack({ ok: false, code: "CLIENT_OUTDATED" });
  });
}

/**
 * Process-level last resort, for anything escaping `onEvent` and the timer
 * containment. Exits non-zero for the supervisor to restart: `game:rejoin`
 * rehydrates from `active_games`, so a restart costs a reconnect, while a
 * server carrying on in an unknown state can wedge a table for good.
 *
 * Installed by `server/index.ts`, which owns the process — `createApp()` must
 * not, since the integration harness boots it in-process.
 */
export function installProcessGuards(): void {
  process.on("unhandledRejection", (reason) => {
    logger.error({ err: reason }, "Unhandled promise rejection — contained");
  });
  process.on("uncaughtException", (err) => {
    logger.fatal({ err }, "Uncaught exception — exiting");
    // Synchronous for pino's default destination, so the fatal line is on the
    // wire before the exit. Exiting is unconditional either way — a guard that
    // could be skipped by a transport that never flushed would be no guard.
    logger.flush?.();
    process.exit(1);
  });
}
