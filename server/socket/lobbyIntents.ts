// server/socket/lobbyIntents.ts — the decisions behind every lobby intent a
// socket makes before a match starts, with every effect passed in as a port so
// `node --test` can drive them with no socket and no Postgres. Not a
// TableAction: those route to the instance holding a live game, and a lobby has
// no game to hold.
import type { Room } from "../../shared/schema.ts";
import type { ReleasedSeat, RoomOpening, roomStore, SeatClaim, SeatedLive, SeatedUser } from "../store/roomStore.ts";
import type { announceIfFilled, scheduleAutoStart } from "./socketTable.ts";
import type { TableActionDraft } from "../game/tableActions.ts";
import type { WireRoomState } from "../../shared/protocol.ts";
import type { z } from "zod";
import type {
  RoomCreateSchema,
  RoomJoinSchema,
  RoomQuickmatchSchema,
  RoomSetVisibilitySchema,
} from "../../shared/socketSchemas.ts";
import type { ServerCode } from "../shared/payload.ts";
import { notAnAnswer, resendIntent } from "../../shared/rejoin.ts";
import { teamsSizeRefusal } from "./socketTable.ts";
import { logger } from "../shared/logger.ts";
import { OK, refuse, type Outcome, type Refusal } from "../shared/refusal.ts";

export interface LobbyPort {
  userId: string;
  socketId: string;
  store: Pick<
    typeof roomStore,
    | "createRoom"
    | "openQuickMatch"
    | "getRoomPlayers"
    | "getRoomByCode"
    | "getRoomById"
    | "seatedRoom"
    | "claimRoomSeat"
    | "liveSeatElsewhere"
    | "updateRoomVisibility"
    | "findQuickMatchCandidates"
  >;
  /** `server/store/friendStore.ts` `blockedAmong`. */
  blockedAmong(userId: string, others: readonly string[]): Promise<boolean>;
  watching: Map<string, string>;
  /** `server/socket/seating.ts` `seatSocket`, the only way a socket takes a seat; false when the socket is gone. */
  seat(roomId: string): Promise<boolean>;
  /** `server/socket/seating.ts` `takeSeatBack`. */
  takeSeatBack(roomId: string): Promise<Outcome>;
  /** Whether the socket can still receive anything. */
  connected(): boolean;
  /** `server/socket/socketTable.ts` `announceReleasedElsewhere`. */
  releasedElsewhere(released: readonly ReleasedSeat[]): Promise<void>;
  /** Gives up the account's seat in a room this socket need not be in. */
  leaveSeat(roomId: string): Promise<void>;
  sendState(state: WireRoomState): void;
  broadcastState(roomId: string, state: WireRoomState): void;
  join(roomId: string): void;
  leave(roomId: string): void;
  /** `server/socket/socketTable.ts` `roomStatePayload`. */
  roomState(room: Room, players: SeatedUser[]): Promise<WireRoomState>;
  table(draft: TableActionDraft): Promise<Outcome>;
  announceFilled(room: Parameters<typeof announceIfFilled>[1], seated: number): Promise<void>;
  /** `server/socket/socketTable.ts` `scheduleAutoStart`. */
  armAutoStart(room: Parameters<typeof scheduleAutoStart>[1], seated: number): void;
  announceChanged(roomId: string): Promise<void>;
  clearLobbyGrace(roomId: string, userId: string): void;
  /** `server/store/presence.ts` `heldBackMs`. */
  heldBackMs(): Promise<number>;
  /** `server/game/gameTimers.ts` `seatHoldMs`. */
  seatHoldMs(): number;
}

type SeatClaimReason = Extract<SeatClaim, { ok: false }>["reason"];

/** Why a seat claim was refused, as the code the client localises. */
const SEAT_CLAIM_REFUSAL = {
  no_room: "ROOM_NOT_FOUND",
  not_waiting: "GAME_ALREADY_STARTED",
  full: "ROOM_FULL",
  held: "SEAT_HELD",
  already_joined: "ALREADY_IN_ROOM",
  not_public: "ROOM_NOT_FOUND",
  empty: "ROOM_NOT_FOUND",
  blocked: "ROOM_NOT_FOUND",
  stays: "ROOM_NOT_FOUND",
  seated_live: "SEATED_ELSEWHERE",
} as const satisfies Record<SeatClaimReason, ServerCode>;

/** A seat in a running match elsewhere is told with that table's identity, which is what the client offers a way back to. */
function refuseClaim(claim: Extract<SeatClaim, { ok: false }>): Refusal {
  if (claim.reason === "seated_live") {
    return refuse(SEAT_CLAIM_REFUSAL[claim.reason], { roomId: claim.room.id, roomCode: claim.room.code });
  }
  return refuse(SEAT_CLAIM_REFUSAL[claim.reason]);
}

/**
 * Runs a claim, and once more when what refused it was a seat row its table does not stand behind:
 * a restart can strand a room `in_progress` with no game, and a vacate whose row delete failed
 * leaves the row. The table is asked only on that refusal; one that cannot answer keeps the seat.
 */
async function claimOnlySeat<C extends { ok: true } | { ok: false; reason: string }>(
  port: LobbyPort,
  claim: () => Promise<C | SeatedLive>
): Promise<C | SeatedLive> {
  const first = await claim();
  if (first.ok || first.reason !== "seated_live") return first;
  const roomId = (first as SeatedLive).room.id;
  const held = await port.table({ kind: "seatHeld", roomId, userId: port.userId });
  if (held.ok || notAnAnswer(held.code)) return first;
  await port.leaveSeat(roomId);
  return claim();
}

type Claimed = Extract<SeatClaim, { ok: true }>;

/**
 * The tail every claimed seat runs, whichever intent claimed it. `seated` runs
 * before the fill is announced, so a failed announcement cannot lose it.
 */
async function takeClaimedSeat(
  port: LobbyPort,
  { room, released }: Claimed
): Promise<void> {
  await port.seat(room.id);
  await port.releasedElsewhere(released);
  const players = await port.store.getRoomPlayers(room.id);
  port.broadcastState(room.id, await port.roomState(room, players));
  await port.announceFilled(room, players.length);
}

export async function createRoomIntent(
  port: LobbyPort,
  p: z.infer<typeof RoomCreateSchema>
): Promise<Outcome> {
  const teams = teamsSizeRefusal(p.gameMode, p.maxPlayers);
  if (teams) return teams;
  const opened = await claimOnlySeat(port, () =>
    port.store.createRoom(port.userId, { gameMode: p.gameMode, maxPlayers: p.maxPlayers })
  );
  return opened.ok ? takeOpenedRoom(port, opened) : refuseClaim(opened);
}

async function takeOpenedRoom(
  port: LobbyPort,
  { room, released }: Extract<RoomOpening, { ok: true }>
): Promise<Outcome> {
  await port.seat(room.id);
  await port.releasedElsewhere(released);

  const players = await port.store.getRoomPlayers(room.id);
  port.sendState(await port.roomState(room, players));
  logger.info({ roomId: room.id, userId: port.userId }, "Room created");
  return OK;
}

export async function joinRoomIntent(port: LobbyPort, { code }: z.infer<typeof RoomJoinSchema>): Promise<Outcome> {
  const room = await port.store.getRoomByCode(code.toUpperCase());
  if (!room) return refuse("ROOM_NOT_FOUND");
  if (room.status !== "waiting") {
    // The way back for a player who left the match: a leave drops the client's own handle on it.
    const back = await port.takeSeatBack(room.id);
    // The client words an ask that never reached the table itself (`undelivered`, lib/sendIntent.ts).
    if (back.ok || resendIntent(back.code)) return back;
    // An owner on an earlier build names no table.
    if (back.code === "SEATED_ELSEWHERE") return back.notice ? back : refuse("SEATED_ELSEWHERE");
    return refuse(notAnAnswer(back.code) ? "SERVER_ERROR" : "GAME_ALREADY_STARTED");
  }

  const claim = await claimOnlySeat(port, () =>
    port.store.claimRoomSeat(room.id, port.userId, port.seatHoldMs())
  );
  if (!claim.ok) return refuseClaim(claim);

  await takeClaimedSeat(port, claim);
  return OK;
}

// A spectator is a viewer with no seat, so sanitizeStateForPlayer already
// blanks every hand for them and every game handler resolves the actor by
// seat and returns. There is no spectator-specific path to get wrong.
export async function spectateRoomIntent(
  port: LobbyPort,
  { code }: z.infer<typeof RoomJoinSchema>
): Promise<Outcome> {
  const room = await port.store.getRoomByCode(code.toUpperCase());
  if (!room) return refuse("ROOM_NOT_FOUND");

  // Told as a code no room has, so a blocked player cannot tell. A seated one is the table's to refuse.
  const seated = (await port.store.getRoomPlayers(room.id)).map((p) => p.userId);
  if (!seated.includes(port.userId) && (await port.blockedAmong(port.userId, seated))) return refuse("ROOM_NOT_FOUND");

  // Before the table admits them: admission already sends its state, over the one they are playing.
  const free = await claimOnlySeat(port, async () => {
    const live = await port.store.liveSeatElsewhere(port.userId, room.id);
    return live ? { ok: false as const, reason: "seated_live" as const, room: live } : { ok: true as const };
  });
  if (!free.ok) return refuseClaim(free);

  const admitted = await port.table({ kind: "spectate", roomId: room.id, userId: port.userId });
  if (!admitted.ok) {
    if (notAnAnswer(admitted.code)) return admitted;
    const why = admitted.code;
    if (why === "SPECTATORS_FULL") return refuse("SPECTATORS_FULL");
    if (why === "ALREADY_IN_ROOM") return refuse("ALREADY_IN_ROOM");
    return refuse(room.status === "waiting" ? "MATCH_NOT_STARTED" : "GAME_NOT_FOUND");
  }

  const previous = port.watching.get(port.socketId);
  if (previous && previous !== room.id) {
    await port.table({ kind: "unspectate", roomId: previous, userId: port.userId });
    port.leave(previous);
  }
  // Its disconnect has already run, and found nothing being watched.
  if (!port.connected()) {
    await port.table({ kind: "unspectate", roomId: room.id, userId: port.userId });
    return OK;
  }
  port.watching.set(port.socketId, room.id);
  port.join(room.id);
  return OK;
}

/**
 * Coming back to a waiting lobby on a new socket. The seat row is the whole
 * proof of membership: it outlives a disconnect for the lobby grace, so a
 * caller still holding one dropped and returned, and anyone else holding the
 * code is arriving, which is `room:join`.
 */
export async function rejoinRoomIntent(port: LobbyPort, { code }: z.infer<typeof RoomJoinSchema>): Promise<Outcome> {
  const named = await port.store.getRoomByCode(code.toUpperCase());
  if (!named) return refuse("ROOM_NOT_FOUND");

  const room = await port.store.seatedRoom(named.id, port.userId);
  if (!room) return refuse("NOT_IN_ROOM");

  const claim = await port.store.claimRoomSeat(room.id, port.userId, port.seatHoldMs());
  if (!claim.ok && claim.reason !== "already_joined") return refuseClaim(claim);

  // Before the seat, which arms it again for a socket already gone.
  port.clearLobbyGrace(room.id, port.userId);
  await port.seat(room.id);
  if (claim.ok) await port.releasedElsewhere(claim.released);

  const players = await port.store.getRoomPlayers(room.id);
  port.broadcastState(room.id, await port.roomState(claim.room, players));
  port.armAutoStart(claim.room, players.length);
  return OK;
}

// Making a room visible to strangers is the host's act and nobody else's, so
// the seat that asked is checked against the row rather than against whatever
// the client believes about who is hosting. A quick match has nobody with that say:
// hidden until a chosen partner is ready, it would let its opener pick whom it matches.
export async function setVisibilityIntent(
  port: LobbyPort,
  roomId: string | null,
  { visibility }: z.infer<typeof RoomSetVisibilitySchema>
): Promise<Outcome> {
  if (!roomId) return { ok: false, code: "NOT_AT_A_TABLE" };

  const room = await port.store.getRoomById(roomId);
  if (!room) return refuse("ROOM_NOT_FOUND");
  if (room.autoStart || room.hostUserId !== port.userId) return refuse("NOT_HOST");
  if (room.status !== "waiting") return refuse("GAME_ALREADY_STARTED");

  await port.store.updateRoomVisibility(roomId, visibility);
  await port.announceChanged(roomId);
  return OK;
}

export async function quickmatchIntent(
  port: LobbyPort,
  { maxPlayers, gameMode }: z.infer<typeof RoomQuickmatchSchema>
): Promise<Outcome> {
  const teams = teamsSizeRefusal(gameMode, maxPlayers);
  if (teams) return teams;

  const wait = await port.heldBackMs();
  if (wait > 0) return refuse("LEFT_MATCH_WAIT", { seconds: Math.ceil(wait / 1000) });

  const tried = new Set<string>();
  for (;;) {
    for await (const roomId of port.store.findQuickMatchCandidates({ userId: port.userId, gameMode, maxPlayers })) {
      if (tried.has(roomId)) continue;
      tried.add(roomId);
      const claim = await claimOnlySeat(port, () =>
        port.store.claimRoomSeat(roomId, port.userId, port.seatHoldMs(), { matchmaking: true })
      );
      if (!claim.ok) {
        if (claim.reason === "seated_live") return refuseClaim(claim);
        continue;
      }

      await takeClaimedSeat(port, claim);
      return OK;
    }

    const opened = await claimOnlySeat(port, () =>
      port.store.openQuickMatch(port.userId, { gameMode, maxPlayers }, tried)
    );
    if (opened.ok) return takeOpenedRoom(port, opened);
    if (opened.reason === "seated_live") return refuseClaim(opened);
  }
}

/**
 * Moves a player waiting in the quick match `from` to one that would have been offered before it,
 * by the claim an arrival makes. Two rooms short of players are left whenever one of them was full,
 * or held a seat, as the other opened.
 */
export async function joinEarlierQuickMatch(
  port: LobbyPort,
  from: Pick<Room, "id" | "gameMode" | "maxPlayers">
): Promise<void> {
  const { id, gameMode, maxPlayers } = from;
  for await (const roomId of port.store.findQuickMatchCandidates({ userId: port.userId, gameMode, maxPlayers, aheadOf: id })) {
    const claim = await port.store.claimRoomSeat(roomId, port.userId, port.seatHoldMs(), { matchmaking: true, from: id });
    if (claim.ok) return takeClaimedSeat(port, claim);
    if (claim.reason === "stays" || claim.reason === "seated_live") return;
  }
}
