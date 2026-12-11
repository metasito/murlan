import type { ClientToServerEvents, IntentEvent, IntentPayload, IntentReply } from "../shared/protocol.ts";
import type { Socket } from "./socket.ts";
import { notAnAnswer } from "../shared/rejoin.ts";

/**
 * How long to wait for the server to say it heard an intent, and how many times
 * to say it again before giving up.
 *
 * Not `Motion`: nothing animates for this long and nothing should. The budget
 * is a round trip on a bad mobile connection plus the server's own work, and
 * three attempts spans a reconnect without letting a doomed play sit on screen.
 */
export const INTENT_ACK_TIMEOUT_MS = 4000;
const INTENT_ATTEMPTS = 3;

/** A `room:` or `game:` intent emitted any other way: the `intents-through-send` guard in eslint.guards.cjs refuses it. */
export type { IntentEvent };

/** The payload is optional only for an intent whose schema needs nothing in it. */
type PayloadArgs<E extends IntentEvent, O> = Record<never, never> extends IntentPayload<E>
  ? [payload?: IntentPayload<E>, options?: O]
  : [payload: IntentPayload<E>, options?: O];

export type SendArgs<E extends IntentEvent> = PayloadArgs<E, { retry?: boolean }>;

/** Acked as an intent is, but not deduped by the server, so it is sent once. */
type InvitePayload = Parameters<ClientToServerEvents["friend:invite"]>[0];

/**
 * "Not yet" refusals that are still an intent's answer: a thrown attempt is forgotten by the table
 * (`applied` in server/game/tableRouter.ts), so resending one may run part of it twice, and a rate
 * limit refuses with a notice the player has already been shown.
 */
const ANSWERS_AN_INTENT: ReadonlySet<string> = new Set(["SERVER_ERROR", "RATE_LIMITED"]);

const resend = (code: string | undefined): boolean => notAnAnswer(code) && !ANSWERS_AN_INTENT.has(code ?? "");

let minted = 0;

/** A dedupe key the server scopes by user, not a secret. */
function mintIntentId(): string {
  minted += 1;
  return `${Date.now().toString(36)}-${minted.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A table answers `game:rejoin` with its state, a waiting lobby `room:rejoin` with its own. */
const REJOIN_ANSWERS = ["game:state", "room:state"] as const;

/** Resolves once either rejoin is answered, or after `ms`. */
function rejoined(socket: Socket, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      for (const event of REJOIN_ANSWERS) socket.off(event, done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    for (const event of REJOIN_ANSWERS) socket.once(event, done);
  });
}

/** `code` is set when the server answered and refused, absent when it never answered. */
export type IntentOutcome = IntentReply;

/**
 * Sends an intent and waits to be told it arrived, retrying while the server
 * stays silent.
 *
 * Socket.IO is at-most-once by its own account — "there is no guarantee that
 * the other side has received it and there will be no retry upon reconnection"
 * — so a play emitted into a failing connection simply vanished, and the only
 * thing the player saw was their turn running out and passing itself.
 *
 * Every attempt carries the same `intentId`, and the server answers a repeat
 * of an intent it already applied with the first answer rather than applying it
 * again — asserted in `tests/integration/intentAcknowledged.test.ts`.
 *
 * A refusal ends it, unless `resend` says otherwise. Repeating
 * something the server has already rejected only delays telling the player.
 */
export function sendIntent<E extends IntentEvent>(
  socket: Socket | null,
  event: E,
  ...args: PayloadArgs<E, { attempts?: number; timeoutMs?: number }>
): Promise<IntentOutcome>;
export function sendIntent(
  socket: Socket | null,
  event: "friend:invite",
  payload: InvitePayload,
  options: { attempts: 1; timeoutMs?: number }
): Promise<IntentOutcome>;
// Not generic: TypeScript cannot carry one `E` through socket.io's event-map types. The signature above pairs them.
export async function sendIntent(
  socket: Socket | null,
  event: IntentEvent | "friend:invite",
  payload?: IntentPayload<IntentEvent> | InvitePayload,
  { attempts = INTENT_ATTEMPTS, timeoutMs = INTENT_ACK_TIMEOUT_MS } = {}
): Promise<IntentOutcome> {
  if (!socket) return { ok: false };
  const message = { ...payload, intentId: mintIntentId() };

  let last: IntentOutcome = { ok: false };
  for (let attempt = 0; attempt < attempts; attempt++) {
    const outcome = await new Promise<IntentOutcome | null>((resolve) => {
      socket
        .timeout(timeoutMs)
        .emit(event, message, (err: unknown, reply: IntentOutcome | undefined) =>
          resolve(err ? null : (reply ?? { ok: true }))
        );
    });
    if (!outcome) continue;
    if (!resend(outcome.code)) return outcome;
    last = outcome;
    if (attempt < attempts - 1) await rejoined(socket, timeoutMs);
  }
  return last;
}

/**
 * The only way the client talks to the server. `retry: false` is for an
 * intent the server does not dedupe, where a second copy is a second room.
 */
export function send<E extends IntentEvent>(
  socket: Socket | null,
  event: E,
  ...[payload, { retry = true } = {}]: SendArgs<E>
): Promise<IntentOutcome> {
  return sendIntent(socket, event as IntentEvent, payload as IntentPayload<IntentEvent>, {
    attempts: retry ? INTENT_ATTEMPTS : 1,
  });
}

/** `friend:invite`, acked and judged as every intent is. */
export function sendInvite(socket: Socket | null, invite: InvitePayload): Promise<IntentOutcome> {
  return sendIntent(socket, "friend:invite", invite, { attempts: 1 });
}

/** Whether the player should be told the intent never landed. */
export function undelivered(outcome: IntentOutcome): boolean {
  return !outcome.ok && (!outcome.code || resend(outcome.code));
}
