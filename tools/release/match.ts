// A round played over the wire by two accounts, for the release smoke match and the two-version test.
// `node tools/release/match.ts <url>` plays one against a running server.
import type { WireGameState, WireRoomState } from "../../shared/protocol.ts";
import { connect, emitAck, legalMove, register, ticket, waitFor, type AnySocket } from "../../tests/soak/blackBox.ts";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";

const TIMEOUT_MS = 15_000;

export interface Seat {
  cookie: string;
  socket: AnySocket;
  state: WireGameState | null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function need<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(what);
  return value;
}

export async function connectSeat(seat: Seat, base: string, headers: Record<string, string>): Promise<void> {
  const socket = need(await connect(base, await ticket(base, seat.cookie, TIMEOUT_MS, headers), TIMEOUT_MS), `no socket to ${base}`);
  socket.on("game:state", ((state: WireGameState) => { seat.state = state; }) as never);
  seat.socket = socket;
}

async function openSeat(base: string, headers: Record<string, string>): Promise<Seat> {
  const { cookie } = await register(base, "smoke", TIMEOUT_MS, headers);
  const seat = { cookie, state: null } as unknown as Seat;
  await connectSeat(seat, base, headers);
  return seat;
}

/** A dealt two-player room, the host connected to `hostBase` and the guest to `guestBase`. */
export async function deal(hostBase: string, guestBase: string, headers: Record<string, string> = {}) {
  const host = await openSeat(hostBase, headers);
  const guest = await openSeat(guestBase, headers);
  const created = waitFor<WireRoomState>(host.socket, "room:state", TIMEOUT_MS);
  host.socket.emit("room:create" as never, { gameMode: "free_for_all", maxPlayers: 2 } as never);
  const room = need(await created, "room:create was not answered");
  const joined = waitFor<WireRoomState>(host.socket, "room:state", TIMEOUT_MS);
  guest.socket.emit("room:join" as never, { code: room.code } as never);
  need(await joined, "room:join was not answered");
  const dealt = Promise.all([host, guest].map((s) => waitFor(s.socket, "game:state", TIMEOUT_MS)));
  host.socket.emit("room:start" as never, {} as never);
  (await dealt).forEach((state) => need(state, "room:start dealt no hand"));
  return { host, guest, roomId: room.roomId };
}

/** Plays legal moves until `moves` are accepted or the round is over. */
export async function play(seats: Seat[], moves = Infinity): Promise<void> {
  const deadline = Date.now() + 120_000;
  const sent = new Set<string>();
  let accepted = 0;
  while (accepted < moves && !seats.every((s) => s.state?.roundOver)) {
    if (Date.now() > deadline) throw new Error(`the match stalled after ${accepted} moves`);
    for (const seat of seats) {
      const move = seat.state && legalMove(seat.state);
      const turn = `${seats.indexOf(seat)} ${seat.state?.turn}`;
      if (!move || sent.has(turn)) continue;
      sent.add(turn);
      const reply = await emitAck(seat.socket, move.event, move.payload, TIMEOUT_MS);
      if (!reply?.ok) throw new Error(`${move.event} was refused: ${JSON.stringify(reply)}`);
      accepted += 1;
    }
    await sleep(50);
  }
}

/** Closes the sockets and deletes the accounts this made. */
export async function cleanUp(base: string, seats: Seat[], headers: Record<string, string> = {}): Promise<void> {
  for (const seat of seats) {
    seat.socket.close();
    const res = await fetch(`${base}/api/users/me`, {
      method: "DELETE",
      headers: { cookie: seat.cookie, ...headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`deleting a smoke account answered ${res.status}`);
  }
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const base = need(process.argv[2], "usage: match.ts <url>");
  const { host, guest } = await deal(base, base);
  await play([host, guest]);
  await cleanUp(base, [host, guest]);
  console.log("smoke match: a round played to its end");
  process.exit(0);
}
