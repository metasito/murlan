// server/socket/socketTable.ts — the room roster and the seat, as every family sees
// them.
//
// These are shared by the room handlers, the gameplay handlers and the
// disconnect path alike, so they live apart from all three: leaving them in
// socket.ts while socket.ts imports the room family would be a cycle.
import { now } from "../http/clock.ts";
import type { Presence, TableRuntime } from "../game/tableRuntime.ts";
import { friendStore } from "../store/friendStore.ts";
import { roomStore, type ReleasedSeat } from "../store/roomStore.ts";
import { logger } from "../shared/logger.ts";
import { isShuttingDown, seatName } from "../game/gameRoom.ts";
import { seatOfUser } from "../game/onlineGameLogic.ts";
import type { OnlineGameState } from "../game/gameRoom.ts";
import {
  lobbyGraceMs,
  arm,
  deadline as timerDeadline,
  pending,
  seatKey,
  clearAllTimersForUser,
  autoStartDelayMs,
  clearAutoStart,
  seatHoldMs,
} from "../game/gameTimers.ts";
import { shownAs } from "../game/userNames.ts";
import { sendGameStateTo } from "../game/gamePersistence.ts";
import { roundOverToResend } from "../game/roundOver.ts";
import { rankedInLobby, rankedInMatch } from "../game/ladderTerms.ts";
import { emitEndMatchVoteState, emitMatchState, emitVoteState } from "../game/tableBroadcasts.ts";
import { armTurnIfIdle } from "../game/gameTurn.ts";
import { payload } from "../shared/payload.ts";
import { modeFits, type GameMode } from "../../lib/game/gameEngine.ts";
import { refuse, type Refusal } from "../shared/refusal.ts";
import { armSeatAsking } from "../game/presenceAnswer.ts";
import type { ServerToClientEvents, WireRoomState } from "../../shared/protocol.ts";
import { bumpSocial } from "../store/presence.ts";
import { track } from "../shared/inFlight.ts";
import { gracesExpired } from "../shared/metrics.ts";

/**
 * Async because the seat holds are part of the room, not an extra message:
 * every broadcast carries them, so no path can seat a player into a lobby that
 * has forgotten which seats are spoken for. A failed read costs the holds and
 * not the roster.
 *
 * `game` is the match dealt at it, where the caller holds one: whom that counts for was settled
 * at its deal. A room past its lobby with no game in hand says nothing of it.
 */
export async function roomStatePayload(
  presence: Pick<Presence, "tablePresence">,
  room: {
    id: string;
    code: string;
    hostUserId: string | null;
    status: WireRoomState["status"];
    gameMode: WireRoomState["gameMode"];
    maxPlayers: number;
    visibility: WireRoomState["visibility"];
    autoStart: boolean;
    joinedByCode: boolean;
  },
  players: { seatIndex: number; userId: string; user: { username: string; figure?: number | null } }[],
  game?: OnlineGameState
): Promise<WireRoomState> {
  const waiting = room.status === "waiting";
  const [holds, rankedFor, here] = await Promise.all([
    waiting
      ? roomStore.getRoomSeatHolds(room, players, seatHoldMs()).catch((err: unknown) => {
          logger.warn({ err, roomId: room.id }, "seat holds read failed; the lobby shows none");
          return [];
        })
      : [],
    game ? rankedInMatch(game) : waiting ? rankedInLobby(friendStore, room, players.map((p) => p.userId)) : undefined,
    waiting ? presence.tablePresence(room.id, players.map((p) => p.userId)) : null,
  ]);
  const at = now();
  return {
    roomId: room.id,
    code: room.code,
    hostUserId: room.hostUserId,
    status: room.status,
    gameMode: room.gameMode,
    maxPlayers: room.maxPlayers,
    visibility: room.visibility,
    autoStart: room.autoStart,
    rankedFor,
    players: players.map((p) => ({
      seatIndex: p.seatIndex,
      userId: p.userId,
      username: p.user.username,
      figure: p.user.figure,
      ...(here && !here.atTable.has(p.userId) && { away: true as const }),
    })),
    // Remaining, never a wall-clock deadline: the client's clock is not the
    // server's, and the difference is the whole length of a short hold.
    seatHolds: holds.map((hold) => ({
      seatIndex: hold.seatIndex,
      username: hold.username,
      expiresInMs: Math.max(0, hold.expiresAt - at),
    })),
  };
}

/** The seats of a running table in the shape `room_players` reads back. */
function seatedHumansOf(game: OnlineGameState) {
  return game.gameState.players.flatMap((player, seatIndex) => {
    const seatUserId = game.playerMap[seatIndex];
    return seatUserId
      ? [{ seatIndex, userId: seatUserId, user: { username: player.name } }]
      : [];
  });
}

/**
 * The room as the live game knows it, for when the `rooms` row cannot be read.
 * `joinCode` rides in the persisted envelope so this survives a restart.
 */
function roomOf(game: OnlineGameState) {
  return {
    id: game.roomId,
    code: game.joinCode,
    hostUserId: game.playerMap[0] ?? null,
    status: "in_progress",
    gameMode: game.gameState.gameMode,
    maxPlayers: game.maxPlayers,
    // Reached only when the rooms row could not be read, and a running game
    // takes nobody either way. Private is the answer that cannot mislead.
    visibility: "private",
    autoStart: false,
    joinedByCode: false,
  } as const;
}

/**
 * Teams is the one mode with a fixed size, checked both where a room is sized
 * and where it is seated. Returns the refusal when the size is wrong, null when
 * the caller may carry on.
 */
export function teamsSizeRefusal(gameMode: GameMode, playerCount: number): Refusal | null {
  if (modeFits(gameMode, playerCount)) return null;
  return refuse("TEAMS_REQUIRE_FOUR");
}

/**
 * Re-sends `room:state` to one rejoining player. The client's only route back
 * into the game screen is `room` -> `/(online)/room` -> `gameState` ->
 * `/(online)/game`, so replying with `game:state` alone strands the player on
 * the lobby holding a live round. A failed roster read must cost the roster and
 * not the reply.
 */
export async function emitRoomStateTo(
  rt: TableRuntime,
  userId: string,
  roomId: string,
  game: OnlineGameState
) {
  const [room, players] = await Promise.all([
    roomStore.getRoomById(roomId).catch((err: unknown) => {
      logger.warn({ err, roomId }, "getRoomById failed; answering from the live game");
      return undefined;
    }),
    roomStore.getRoomPlayers(roomId).catch((err: unknown) => {
      logger.warn({ err, roomId }, "getRoomPlayers failed; answering from the live roster");
      return [];
    }),
  ]);
  // A running game always seats at least one human, so an empty roster is the
  // rows being gone rather than the table being empty.
  const payload = await roomStatePayload(
    rt.presence,
    room ?? roomOf(game),
    players.length > 0 ? players : seatedHumansOf(game),
    game
  );
  rt.out.user(userId).emit("room:state", payload);
}

/** The table as it stands, to one account arriving at it, seated or watching. */
export function showTable(rt: TableRuntime, userId: string, game: OnlineGameState): void {
  void track(
    shownAs([...Object.values(game.playerMap), ...[...game.vacatedSeats.values()].map((seat) => seat.userId)]).then(
      (people) => rt.out.user(userId).emit("game:figures", [...people.values()].map(({ username, figure }) => ({ username, figure }))),
      (err: unknown) => logger.warn({ err, roomId: game.roomId }, "figures read failed; the table is drawn by its names")
    )
  );
  sendGameStateTo(rt, userId, game, { asked: true });
  // The client reads this as the framing of a round that has just begun and
  // zeroes the match verdict along with it, so it is only right while one is
  // running — at the results screen `game:round_over` owns that.
  if (!game.gameState.roundOver) {
    emitMatchState(rt.out.user(userId), game);
  } else {
    // An arrival at the results screen: everyone still in the room got
    // `game:round_over` when the round ended, but this socket was not one of them.
    // Re-sent to this account only, so a client that never left is not told
    // its own round twice.
    const over = roundOverToResend(game);
    if (over) rt.out.user(userId).emit("game:round_over", over);
    // Even without one: a restart restores no votes, and the client keeps its
    // tally across a finished table re-sent.
    emitVoteState(rt.out.user(userId), game);
  }
  const achievementIds = game.unlocked?.[userId];
  if (achievementIds) rt.out.user(userId).emit("game:achievements_unlocked", { achievementIds });
  emitEndMatchVoteState(rt.out.user(userId), game);
  for (const other of Object.values(game.playerMap)) {
    const deadline = timerDeadline("disconnect", seatKey(game.roomId, other));
    if (other === userId || deadline === undefined) continue;
    const otherSeat = seatOfUser(game.playerMap, other);
    const otherName = seatName(game, otherSeat);
    const seconds = Math.max(1, Math.ceil((deadline - now()) / 1000));
    rt.out.user(userId).emit("game:player_disconnected", {
      userId: other,
      username: otherName,
      seatIndex: otherSeat,
      ...payload("PLAYER_DISCONNECTED_GRACE", { username: otherName, seconds }),
    });
  }
}

/**
 * Tells a player, and their table, that they are back.
 *
 * The one emitter of `game:player_reconnected`, so its payload cannot differ
 * between the two paths that reach it. Everything here is addressed to the
 * account rather than to a socket: this runs on the instance that owns the
 * game, which is not necessarily the one holding the player's connection. The
 * caller owns the seat check and the `room_players` row — the grace-timer path
 * still holds one, the rejoin path may not.
 */
export async function announceRejoin(
  rt: TableRuntime,
  userId: string,
  roomId: string,
  game: OnlineGameState,
  /** False for a client that only asked for the table again: the room is not told of a return. */
  { returned }: { returned: boolean } = { returned: true }
) {
  const seatIndex = seatOfUser(game.playerMap, userId);
  const username = seatName(game, seatIndex);
  // Caught, not propagated: the handler's blanket catch would turn a failed
  // roster refresh into a SERVER_ERROR that costs a live game.
  await emitRoomStateTo(rt, userId, roomId, game).catch((err: unknown) =>
    logger.warn({ err, roomId, userId }, "emitRoomStateTo failed")
  );
  showTable(rt, userId, game);
  if (returned) {
    rt.out.room(roomId).emit("game:player_reconnected", {
      userId,
      username,
      seatIndex,
      ...payload("PLAYER_RECONNECTED", { username }),
    });
  }
  armTurnIfIdle(rt, roomId);
}

/**
 * Holds a lobby seat open for the lobby grace, then releases it.
 *
 * The seat row staying put is what makes `room:rejoin` work without a memory of who dropped.
 */
export function armLobbyGrace(
  rt: TableRuntime,
  roomId: string,
  userId: string,
  graceMs = lobbyGraceMs()
): Promise<void> | void {
  // A shutdown is not a blip. Holding the seat would leave a `waiting` lobby
  // full of players who are already gone, and the next process has no memory
  // of the timer that was going to clear it.
  if (isShuttingDown()) {
    return handleSeatRelease(rt, roomId, userId, { source: "disconnect" });
  }
  // Back in *this* room, not merely back online: a player who reconnects
  // straight into a different lobby is no longer holding this seat, and
  // asking only whether they have a socket would leave it held.
  armSeatAsking("lobbyGrace", seatKey(roomId, userId), graceMs, () => rt.presence.isAtTable(userId, roomId), {
    back: async () => {},
    away: async () => {
      gracesExpired.inc({ grace: "lobby" });
      await handleSeatRelease(rt, roomId, userId, { source: "disconnect" });
      logger.info({ userId, roomId }, "Lobby grace expired — seat released");
    },
    failed: (err) => logger.error({ err, userId, roomId }, "Lobby grace handler failed"),
  });
}

/**
 * An invitee is not in the room, so `rt.out.room(roomId)` never reaches them; the
 * account's own room is the only channel that does. The room's code rides along
 * because a client may be holding a second invite it must not act on.
 */
function tellInvitees<E extends "friend:invite_retired" | "friend:room_joinable">(
  rt: TableRuntime,
  inviteeIds: string[],
  event: E,
  ...payload: Parameters<ServerToClientEvents[E]>
): void {
  bumpSocial(inviteeIds);
  for (const inviteeId of inviteeIds) {
    rt.out.user(inviteeId).emit(event, ...payload);
  }
}

/**
 * Re-reads a waiting room and tells everyone seated in it what it now is.
 * Every path that changes a seat hold or the room's own visibility routes
 * through here — a lobby's "held for", and whether strangers can see the
 * room, must change on the same event that changed it, not on whatever
 * broadcast happens to come along next.
 */
export async function announceRoomChanged(rt: TableRuntime, roomId: string): Promise<void> {
  const [room, players] = await Promise.all([
    roomStore.getRoomById(roomId).catch((err: unknown) => {
      logger.warn({ err, roomId }, "Failed to read the room while announcing a room change");
      return null;
    }),
    roomStore.getRoomPlayers(roomId).catch((err: unknown) => {
      logger.warn({ err, roomId }, "Failed to read the roster while announcing a room change");
      return null;
    }),
  ]);
  if (!room || !players) return;
  rt.out.room(roomId).emit("room:state", await roomStatePayload(rt.presence, room, players));
}

/** Retires every invite pointing at a room that can no longer be joined. */
export async function retireRoomInvites(
  rt: TableRuntime,
  roomId: string,
  roomCode: string
): Promise<void> {
  const invitees = await friendStore.clearGameInvites(roomId).catch((err) => {
    logger.warn({ err, roomId }, "Failed to clear the invites of a room that closed");
    return [] as string[];
  });
  tellInvitees(rt, invitees, "friend:invite_retired", { roomCode });
  if (invitees.length > 0) await announceRoomChanged(rt, roomId);
}

/**
 * The room's last seat went, or came back. The rows are left alone: a full room
 * is not a finished one, and an invite deleted when a stranger sat down could
 * not return when they left.
 */
async function announceRoomJoinable(
  rt: TableRuntime,
  roomId: string,
  roomCode: string,
  joinable: boolean
): Promise<void> {
  const invitees = await friendStore.getRoomInvitees(roomId).catch((err: unknown) => {
    logger.warn({ err, roomId, joinable }, "Failed to read who holds an invite to a room");
    return [] as string[];
  });
  tellInvitees(rt, invitees, "friend:room_joinable", { roomCode, joinable });
}

/**
 * Announces a room that has just taken its last seat. Every path that seats a
 * player calls this, so a lobby filled by quickmatch is as closed as one filled
 * by code — the same public lobby a host can still invite friends into.
 */
export async function announceIfFilled(
  rt: TableRuntime,
  room: {
    id: string;
    code: string;
    maxPlayers: number;
    hostUserId: string | null;
    autoStart: boolean;
  },
  seated: number
): Promise<void> {
  if (seated < room.maxPlayers) return;
  await announceRoomJoinable(rt, room.id, room.code, false);
  scheduleAutoStart(rt, room, seated);
}

/**
 * Deals a matchmade table on its own once it is full.
 *
 * Strangers matched together have nobody among them who agreed to host, so
 * waiting on the seat quickmatch happened to create first is waiting on
 * someone who never asked for the job (#1088). A room from `room:create` is
 * `autoStart: false` and still waits for its host.
 *
 * The room is read again when the timer fires rather than trusted from the
 * moment it was armed: a seat can empty in between, and dealing then would
 * start a match the table no longer has.
 *
 * The countdown dies with its process while the seats stay full, so a player back
 * in the lobby arms it as well as the one who fills it.
 */
export function scheduleAutoStart(
  rt: TableRuntime,
  room: { id: string; maxPlayers: number; autoStart: boolean },
  seated: number
): void {
  if (!room.autoStart || seated < room.maxPlayers || pending("autoStart", room.id)) return;

  arm("autoStart", room.id, autoStartDelayMs(), () => {
    void track((async () => {
      try {
        const current = await roomStore.getRoomById(room.id);
        if (!current || current.status !== "waiting" || !current.hostUserId) return;
        const players = await roomStore.getRoomPlayers(room.id);
        if (players.length < current.maxPlayers) return;
        const outcome = await rt.route({
          kind: "startMatch",
          roomId: room.id,
          userId: current.hostUserId,
          fillWithBots: false,
        });
        // Nobody pressed anything, so a refusal is logged, never shown.
        if (!outcome.ok) {
          logger.warn({ roomId: room.id, code: outcome.code }, "Matchmade table refused to deal itself");
        }
      } catch (err) {
        logger.warn({ err, roomId: room.id }, "Matchmade table failed to deal itself");
      }
    })());
  });
}

/**
 * Releases a seat: the room_players row, the user's timers, and the seat in a
 * live game. A `room:leave` and a lost connection differ only in what the
 * caller can hand over, so the seat-side work lives in one place.
 *
 * Runs on the disconnect path inside a `void (async () => …)`, so every store
 * call is `.catch`-guarded: an unguarded throw there strands the room.
 */
export async function handleSeatRelease(
  rt: TableRuntime,
  roomId: string,
  userId: string,
  opts: {
    socket?: { id: string; leave: (r: string) => void };
    source: "leave" | "disconnect";
    /** The player asked to leave (`vacateSeat`). */
    waits?: boolean;
  }
) {
  clearAllTimersForUser(userId, roomId);
  clearAutoStart(roomId);

  const released = await roomStore.releaseSeat(roomId, userId).catch((err) => {
    logger.warn(
      { err, roomId, userId, source: opts.source },
      "Failed to release the room_players row — the seat stays counted as taken"
    );
    return null;
  });
  opts.socket?.leave(roomId);

  // A failed release says nothing about whether a game holds the seat, and a
  // held seat must still go to a bot; a room with no game answers the vacate
  // with a refusal and nothing else.
  const how = { left: opts.source === "leave", waits: opts.waits };
  if (!released) {
    await rt.route({ kind: "vacate", roomId, userId, ...how });
    return;
  }
  await announceRelease(rt, userId, released, how);
}

/**
 * The seats a claim elsewhere gave up in its own transaction (`roomStore` `lockForOnlySeat`), for
 * the rest of what `handleSeatRelease` does for a leave.
 */
export async function announceReleasedElsewhere(
  rt: TableRuntime,
  userId: string,
  released: readonly ReleasedSeat[]
): Promise<void> {
  for (const { room } of released) {
    clearAllTimersForUser(userId, room.id);
    clearAutoStart(room.id);
  }
  for (const seat of released) {
    await announceRelease(rt, userId, seat, { left: true }).catch((err: unknown) =>
      logger.warn({ err, roomId: seat.room.id, userId }, "Could not tell a room its player took a seat elsewhere")
    );
  }
}

async function announceRelease(rt: TableRuntime, userId: string, { room, remaining, emptied }: ReleasedSeat, how: { left: boolean; waits?: boolean }): Promise<void> {
  const roomId = room.id;
  if (emptied) {
    await retireRoomInvites(rt, roomId, room.code);
  } else if (room.status === "waiting") {
    rt.out.room(roomId).emit("room:state", await roomStatePayload(rt.presence, room, remaining));
    // Only the edge, matching the filling side: a 4-seat lobby going 2 → 1 was
    // joinable before and after, and its invitees have nothing to re-ask.
    if (remaining.length === room.maxPlayers - 1) {
      await announceRoomJoinable(rt, roomId, room.code, true);
    }
  } else {
    // Routed rather than read out of this process's own map: the seat is live
    // in whichever instance holds the game, and reading `activeGames` here
    // found nothing whenever the player's socket had landed anywhere else.
    await rt.route({ kind: "vacate", roomId, userId, ...how });
  }
}
