// server/socket/seating.ts — the one way a socket takes a seat. A seated socket is
// never also watching another table: `publishState` sends a watched
// table's state to the watcher's user room, so it would reach the player's own
// table as traffic from somewhere else.
import type { GameSocket as Socket } from "./socketTypes.ts";
import type { TableRuntime } from "../game/tableRuntime.ts";
import { isShuttingDown, socketRoomMap, spectatorRoomMap, userRoom, userSocketMap } from "../game/gameRoom.ts";
import { roomStore } from "../store/roomStore.ts";
import { lobbyGraceMs, openedRoomGraceMs } from "../game/gameTimers.ts";
import { announceRoomChanged, armLobbyGrace } from "./socketTable.ts";
import { logger } from "../shared/logger.ts";
import type { Outcome } from "../shared/refusal.ts";
import { seatPresence, unseatPresence } from "../store/presence.ts";
import { track } from "../shared/inFlight.ts";
import { countRejoin } from "../shared/metrics.ts";

export async function stopSpectating(rt: TableRuntime, socket: Socket, userId: string): Promise<void> {
  const roomId = spectatorRoomMap.get(socket.id);
  if (!roomId) return;
  spectatorRoomMap.delete(socket.id);
  socket.leave(roomId);
  await rt.route({ kind: "unspectate", roomId, userId });
}

/**
 * Resolves false when the socket closed before the seat reached it. Its disconnect has run by then
 * and found no room, so the seat is dropped here, under the grace that disconnect would have armed.
 */
export async function seatSocket(
  rt: TableRuntime,
  socket: Socket,
  userId: string,
  roomId: string
): Promise<boolean> {
  if (socket.disconnected) {
    await seatDropped(rt, roomId, userId, socket.handshake.issued);
    return false;
  }
  // Left before joining: a watcher sitting down at the table it watched would
  // otherwise leave the room it has just joined.
  const unspectated = stopSpectating(rt, socket, userId);
  const before = socketRoomMap.get(socket.id);
  if (before !== undefined && before !== roomId) socket.leave(before);
  socket.join(roomId);
  socketRoomMap.set(socket.id, roomId);
  seatPresence(socket.id, roomId);
  await unspectated;
  return true;
}

/** Back to a seat at a table already dealt, held still or given up in this match: the table decides whose it is. */
export async function takeSeatBack(rt: TableRuntime, socket: Socket, userId: string, roomId: string): Promise<Outcome> {
  const seated = socketRoomMap.get(socket.id) === roomId;
  const outcome = await rt.route({ kind: "rejoin", roomId, userId, connectedAt: socket.handshake.issued, seated });
  // Only once the table has accepted them: a socket joined to a room it
  // holds no seat at would receive every broadcast for that table.
  if (outcome.ok) {
    countRejoin("OK");
    await seatSocket(rt, socket, userId, roomId);
  }
  return outcome;
}

/**
 * A seated socket is gone, or may be: seen by its own instance's disconnect, or by the sweep of an
 * instance whose liveness lapsed, dead or only stalled. The seat is held under the grace its
 * table's state calls for, whose expiry asks the cluster again. `connectedAt` is the handshake on
 * the socket's own clock, or from a sweep the store's stamp of its connect: `seatLostAction`
 * orders it against a rejoin's handshake across that skew, as it does between instances.
 */
export async function seatDropped(rt: TableRuntime, roomId: string, userId: string, connectedAt: number | undefined): Promise<void> {
  // Whether this is a round in progress, a finished table or a waiting
  // lobby is a question about the game, which lives in one instance's
  // memory — and not necessarily this one. Reading `activeGames` here
  // read every table held elsewhere as a lobby and released the seat.
  // A lobby has no game anywhere, so a process on its way out need not
  // spend its last seconds asking.
  const leaving = isShuttingDown();
  const lobby = leaving && (await roomStore.getRoomById(roomId))?.status === "waiting";
  const seat = lobby ? { ok: false, code: "NO_LIVE_GAME" } : await rt.route({ kind: "seatLost", roomId, userId, connectedAt });
  // Only "no game anywhere" is a lobby. `NOT_SEATED` is the owner
  // saying the table is live and this account holds no seat at it, and
  // `TABLE_UNREACHABLE` is nobody having answered — releasing a seat on
  // either would be acting on a question that was never answered.
  if (seat.code !== "NO_LIVE_GAME") return;

  // No instance holds a game for this room. Nobody is mid-turn, but the
  // seat is still theirs: releasing it on the disconnect itself made a
  // two-second hiccup cost a player their place in a room they were
  // waiting in.
  const room = leaving
    ? undefined
    : await roomStore.getRoomById(roomId).catch((err: unknown) => {
        logger.warn({ err, roomId, userId }, "Could not read whose room a lost seat is in; it is held for the short grace");
        return undefined;
      });
  if (room?.status !== "waiting") return void (await armLobbyGrace(rt, roomId, userId));
  await armLobbyGrace(rt, roomId, userId, room.autoStart ? lobbyGraceMs() : openedRoomGraceMs());
  await announceRoomChanged(rt, roomId);
}

/** The room the socket was seated in, which it no longer is. */
export function unseatSocket(socketId: string): string | undefined {
  const roomId = socketRoomMap.get(socketId);
  socketRoomMap.delete(socketId);
  unseatPresence(socketId);
  return roomId;
}

/** The sockets this instance has seated in a room. */
export function socketsSeatedHere(rt: TableRuntime, roomId: string): Socket[] {
  return [...socketRoomMap].flatMap(([socketId, seated]) => {
    const socket = seated === roomId ? rt.transport.sockets.sockets.get(socketId) : undefined;
    return socket ? [socket] : [];
  });
}

/** Seats whichever socket is the account's by now: `socket` can have been replaced while its seat was being moved. */
export function seatAccount(rt: TableRuntime, socket: Socket, userId: string, roomId: string): Promise<boolean> {
  return seatSocket(rt, rt.transport.sockets.sockets.get(userSocketMap.get(userId) ?? "") ?? socket, userId, roomId);
}

const STOP_SPECTATING = "stop-spectating";
/** As long as a forwarded table action's try (`server/game/tableRouter.ts`). */
const TELL_WITHIN_MS = 1_500;

function stopLocalSpectating(rt: TableRuntime, userId: string): Promise<unknown> {
  const ids = [...(rt.transport.sockets.adapter.rooms.get(userRoom(userId)) ?? [])];
  return Promise.all(
    ids.flatMap((id) => {
      const socket = rt.transport.sockets.sockets.get(id);
      return socket ? [stopSpectating(rt, socket, userId)] : [];
    })
  );
}

async function tellTheirInstance(rt: TableRuntime, userId: string): Promise<void> {
  const at = await rt.peers.instanceOf(userId);
  if (at && at !== rt.peers.self) await rt.peers.send(at, { kind: STOP_SPECTATING, userId });
}

/**
 * For a seat taken while the socket was elsewhere: a match starting deals in
 * players whose sockets may live on any instance, and `spectatorRoomMap` is
 * per instance.
 *
 * Resolves once the message is in the instance's inbox, not once it is acted on: that inbox is
 * read in order, so it is acted on before any state of the table this seat was taken at.
 */
export async function stopSpectatingEverywhere(rt: TableRuntime, userId: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const told = tellTheirInstance(rt, userId).catch((err: unknown) =>
    logger.warn({ err, userId }, "Could not tell an account's instance it stopped watching")
  );
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, TELL_WITHIN_MS);
  });
  try {
    await Promise.all([Promise.race([told, late]), stopLocalSpectating(rt, userId)]);
  } finally {
    clearTimeout(timer);
  }
}

export function registerStopSpectating(rt: TableRuntime) {
  rt.peers.on(STOP_SPECTATING, ({ userId }) => {
    if (typeof userId !== "string") return;
    void track(
      stopLocalSpectating(rt, userId).catch((err: unknown) =>
        logger.warn({ err, userId }, "Could not stop an account watching")
      )
    );
  });
}
