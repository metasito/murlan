// tests/soak/blackBox.ts — one external client, for harnesses that drive a
// server they did not start (the load harness). Deliberately not
// tests/helpers/client.ts: that imports the server's own store modules, and a
// harness pointed at staging must speak only the wire protocol.
import { io, type Socket } from "socket.io-client";
import { gameStateSchema, PROTOCOL_VERSION, type PackedGameState, type WireGameState } from "../../shared/protocol.ts";
import { getAllValidPlays, getValidGivebackCards, tableDemand } from "../../lib/game/gameEngine.ts";
import { moveIntent } from "../helpers/moveIntent.ts";
import { uniqueUsername } from "../e2e/helpers/uniqueUsername.ts";

export type AnySocket = Socket<Record<string, (...args: never[]) => void>, Record<string, (...args: never[]) => void>>;

const PASSWORD = "black-box-harness-pw";

/**
 * Every request carries a deadline: a harness pointed at a hung instance
 * must fail in bounded time and name the step, not wait for the CI job's
 * timeout to kill it with no verdict at all.
 */
export async function register(
  base: string,
  tag: string,
  timeoutMs = 10_000,
  headers: Record<string, string> = {},
  email = (name: string) => `${name}@example.test`
): Promise<{ cookie: string; username: string }> {
  const name = uniqueUsername(`${tag}_`);
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ username: name, password: PASSWORD, email: email(name) }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (res.status !== 202) throw new Error(`register on ${base} answered ${res.status}: ${text}`);
  const cookie = res.headers.get("set-cookie");
  if (!cookie) throw new Error(`register on ${base} set no session cookie`);
  return { cookie, username: name };
}

export async function ticket(
  base: string,
  cookie: string,
  timeoutMs = 10_000,
  headers: Record<string, string> = {}
): Promise<string> {
  const res = await fetch(`${base}/api/auth/socket-ticket`, {
    method: "POST",
    headers: { cookie, ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (res.status !== 200) throw new Error(`socket-ticket on ${base} answered ${res.status}: ${text}`);
  return (JSON.parse(text) as { ticket: string }).ticket;
}

export function connect(base: string, ticketValue: string, timeoutMs: number): Promise<AnySocket | null> {
  const socket = io(base, {
    auth: { protocolVersion: PROTOCOL_VERSION, ticket: ticketValue },
    transports: ["websocket"],
    reconnection: false,
    timeout: timeoutMs,
  }) as AnySocket;
  // The server holds a socket's next state until the last is acknowledged.
  socket.on("game:state", ((_state: PackedGameState, ack?: () => void) => ack?.()) as never);
  return new Promise((resolve) => {
    const timer = setTimeout(() => { socket.close(); resolve(null); }, timeoutMs);
    socket.once("connect", () => { clearTimeout(timer); resolve(socket); });
    socket.once("connect_error", () => { clearTimeout(timer); socket.close(); resolve(null); });
  });
}

export function waitFor<T>(socket: AnySocket, event: string, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const handler = ((payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    }) as never;
    const timer = setTimeout(() => {
      // A timed-out wait leaves no listener behind to consume the next
      // phase's event or hold the socket's handler list open.
      socket.off(event, handler);
      resolve(null);
    }, timeoutMs);
    socket.once(event, handler);
  });
}

export interface IntentReplyView {
  ok?: boolean;
  code?: string;
}

export function emitAck(socket: AnySocket, event: string, payload: unknown, timeoutMs: number): Promise<IntentReplyView | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    (socket.emit as unknown as (e: string, p: unknown, ack: (r: IntentReplyView) => void) => void)(
      event, payload, (reply) => { clearTimeout(timer); resolve(reply); }
    );
  });
}

let intents = 0;

/**
 * The legal move `sent` asks this seat for, or null when it is not this
 * seat's move. Legality from the engine, never restated: a harness that plays
 * illegally measures the rejection path and calls it capacity.
 */
export function legalMove(sent: PackedGameState): { event: string; payload: Record<string, unknown> } | null {
  const state = gameStateSchema.parse(sent) as unknown as WireGameState;
  const seat = state.viewerSeatIndex;
  if (typeof seat !== "number" || seat < 0 || state.roundOver) return null;
  intents += 1;
  const intentId = `bb-${intents}`;
  const phase = state.exchangePhase;
  if (phase?.kind === "open") {
    if (phase.winnerIdx !== seat) return null;
    const card = getValidGivebackCards(state.players[seat]?.hand ?? [], phase.cardFromLoser.id)[0];
    return card ? moveIntent({ kind: "giveback", cardId: card.id }, state.turn, intentId) : null;
  }
  if (state.currentTurnIndex !== seat) return null;
  const plays = getAllValidPlays(state.players[seat]?.hand ?? [], tableDemand(state));
  if (plays.length === 0) return moveIntent({ kind: "pass" }, state.turn, intentId);
  return moveIntent({ kind: "play", cardIds: plays[0]!.cards.map((c) => c.id) }, state.turn, intentId);
}
