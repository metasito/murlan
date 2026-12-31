// server/socket/socketRooms.ts — everything a player does *before* a match starts:
// opening a room, joining one, watching one, leaving, and starting the game.
//
// Registration is synchronous and runs before the connection handler's first
// `await`, exactly as it did inline. Socket.IO drops a packet that arrives
// with no listener attached, and the client emits on its own `connect`.
import type { HandlerContext } from "./socketTypes.ts";
import type { TableRuntime } from "../game/tableRuntime.ts";
import { logger } from "../shared/logger.ts";
import { track } from "../shared/inFlight.ts";
import { heldBackMs } from "../store/presence.ts";
import { friendStore } from "../store/friendStore.ts";
import { roomStore } from "../store/roomStore.ts";
import { inTurn, onEvent } from "./socketSafety.ts";
import { isShuttingDown, socketRoomMap, spectatorRoomMap } from "../game/gameRoom.ts";
import { clearLobbyGrace, quickMatchMergeMs, seatHoldMs } from "../game/gameTimers.ts";
import { OK, type Outcome } from "../shared/refusal.ts";
import { trackStep } from "../shared/usage.ts";
import {
  handleSeatRelease,
  roomStatePayload,
  announceIfFilled,
  scheduleAutoStart,
  announceReleasedElsewhere,
  announceRoomChanged,
} from "./socketTable.ts";
import { seatAccount, seatSocket, socketsSeatedHere, stopSpectating, takeSeatBack, unseatSocket } from "./seating.ts";
import { REJOIN_LIMIT } from "../../shared/rejoin.ts";
import {
  type LobbyPort,
  createRoomIntent,
  joinEarlierQuickMatch,
  joinRoomIntent,
  quickmatchIntent,
  rejoinRoomIntent,
  setVisibilityIntent,
  spectateRoomIntent,
} from "./lobbyIntents.ts";
import {
  NoPayloadSchema,
  RoomCreateSchema,
  RoomJoinSchema,
  RoomLeaveSchema,
  RoomRejoinSchema,
  RoomSpectateSchema,
  RoomQuickmatchSchema,
  RoomSetVisibilitySchema,
  RoomStartSchema,
} from "../../shared/socketSchemas.ts";

function lobbyPort({ rt, socket, userId }: HandlerContext): LobbyPort {
  return {
    userId,
    socketId: socket.id,
    store: roomStore,
    blockedAmong: friendStore.blockedAmong,
    watching: spectatorRoomMap,
    seat: (roomId) => seatSocket(rt, socket, userId, roomId),
    takeSeatBack: (roomId) => takeSeatBack(rt, socket, userId, roomId),
    connected: () => socket.connected,
    releasedElsewhere: (released) => announceReleasedElsewhere(rt, userId, released),
    leaveSeat: (roomId) => handleSeatRelease(rt, roomId, userId, { socket, source: "leave" }),
    sendState: (state) => socket.emit("room:state", state),
    broadcastState: (roomId, state) => rt.out.room(roomId).emit("room:state", state),
    join: (roomId) => socket.join(roomId),
    leave: (roomId) => socket.leave(roomId),
    roomState: (room, players) => roomStatePayload(rt.presence, room, players),
    table: (draft) => rt.route(draft),
    announceFilled: (room, seated) => announceIfFilled(rt, room, seated),
    armAutoStart: (room, seated) => scheduleAutoStart(rt, room, seated),
    announceChanged: (roomId) => announceRoomChanged(rt, roomId),
    clearLobbyGrace,
    heldBackMs: () => heldBackMs(userId),
    seatHoldMs,
  };
}

/** Moves this instance's players out of the quick matches short of them into earlier ones. */
export async function mergeQuickMatches(rt: TableRuntime): Promise<void> {
  if (isShuttingDown() || socketRoomMap.size === 0) return;
  for (const room of await roomStore.roomsToMerge(seatHoldMs())) {
    for (const socket of socketsSeatedHere(rt, room.id)) {
      const userId = socket.data.userId as string;
      const port = { ...lobbyPort({ rt, socket, userId }), seat: (roomId: string) => seatAccount(rt, socket, userId, roomId) };
      // Read again in its turn: it may have left, or been replaced, since the pass found it here.
      await inTurn(socket, async () => {
        if (socketRoomMap.get(socket.id) === room.id) await joinEarlierQuickMatch(port, room);
      }).catch((err: unknown) => logger.warn({ err, roomId: room.id }, "Could not move a player to an earlier quick match"));
    }
  }
}

/** A pass still running when the next is due is let finish. */
export function startMergingQuickMatches(rt: TableRuntime): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void track(
      mergeQuickMatches(rt)
        .catch((err: unknown) => logger.warn({ err }, "Could not merge the quick matches short of players"))
        .finally(() => { running = false; })
    );
  }, quickMatchMergeMs());
  (timer as unknown as { unref?: () => void }).unref?.();
  return () => clearInterval(timer);
}

export function registerRoomHandlers({ rt, socket, userId }: HandlerContext) {

    const lobby = lobbyPort({ rt, socket, userId });

    const countSeat = async (seating: Promise<Outcome>): Promise<Outcome> => {
      const outcome = await seating;
      if (outcome.ok) trackStep("room.joined", userId);
      return outcome;
    };

    onEvent(socket, "room:create", RoomCreateSchema, (p) => countSeat(createRoomIntent(lobby, p)), {
      limit: 5,
      windowMs: 60_000,
    });

    onEvent(socket, "room:spectate", RoomSpectateSchema, (p) => spectateRoomIntent(lobby, p), {
      limit: 10,
      windowMs: 60_000,
    });

    // Through onEvent like every other inbound event, not a bare socket.on.
    // It carries no payload, so validation is moot, but the rate limit and the
    // per-event error containment are not — and an event registered outside
    // the wrapper is exactly the one nobody remembers to check.
    onEvent(
      socket,
      "room:unspectate",
      NoPayloadSchema,
      async () => {
        await stopSpectating(rt, socket, userId);
        return OK;
      },
      // Matches room:spectate: leaving cannot be cheaper to spam than joining.
      { limit: 10, windowMs: 60_000 }
    );

    onEvent(socket, "room:join", RoomJoinSchema, (p) => countSeat(joinRoomIntent(lobby, p)), {
      limit: 10,
      windowMs: 60_000,
    });

    // Without this the returning socket has no socketRoomMap entry, so every
    // later room event resolves to no room and is refused.
    onEvent(socket, "room:rejoin", RoomRejoinSchema, (p) => rejoinRoomIntent(lobby, p), {
      ...REJOIN_LIMIT,
    });

    onEvent(
      socket,
      "room:leave",
      RoomLeaveSchema,
      async ({ roomId, crashed }) => {
        const here = socketRoomMap.get(socket.id);
        // A named room is the client's word: only a seat this account holds is released.
        const leavingRoomId = roomId && roomId !== here ? (await roomStore.seatedRoom(roomId, userId))?.id : here;
        if (!leavingRoomId) return OK;
        if (leavingRoomId === here) unseatSocket(socket.id);

        await handleSeatRelease(rt, leavingRoomId, userId, { socket, source: "leave", waits: !crashed });
        return OK;
      },
      { limit: 20, windowMs: 60_000 }
    );

    onEvent(
      socket,
      "room:setVisibility",
      RoomSetVisibilitySchema,
      (p) => setVisibilityIntent(lobby, socketRoomMap.get(socket.id) ?? null, p),
      { limit: 20, windowMs: 60_000 }
    );

    onEvent(socket, "room:quickmatch", RoomQuickmatchSchema, (p) => countSeat(quickmatchIntent(lobby, p)), {
      limit: 10,
      windowMs: 60_000,
    });

    onEvent(
      socket,
      "room:start",
      RoomStartSchema,
      async ({ fillWithBots, botPersonality, matchLength }) => {
        const roomId = socketRoomMap.get(socket.id);
        if (!roomId) return { ok: false, code: "NOT_AT_A_TABLE" };
        // Routed like every other table action: between the rounds of a match
        // the game already exists, and it exists on whichever instance dealt
        // the last one rather than on whichever one is holding the host.
        return rt.route({
          kind: "startMatch",
          roomId,
          userId,
          fillWithBots,
          botPersonality,
          matchLength,
        });
      },
      { limit: 10, windowMs: 60_000 }
    );
}
