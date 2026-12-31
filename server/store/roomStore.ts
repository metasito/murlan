import { now } from "../http/clock.ts";
import { eq, and, asc, desc, gt, inArray, ne, notExists, or, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, transaction, type Database, type Tx } from "./db.ts";
import { users, rooms, roomPlayers, gameInvites, activeGames, activeGameSettled, friends, userBlocks } from "../../shared/schema.ts";
import type { User, Room, RoomPlayer, RoomVisibility } from "../../shared/schema.ts";
import type { HeldSeat } from "../../shared/protocol.ts";
import { heldSeats, renumbering, seatForClaim, settleRelease, startRefusal } from "../game/seatAllocation.ts";
import type { SeatHold, SeatInvite, SeatedPlayer, SeatingRoom } from "../game/seatAllocation.ts";
import { generateRoomCode } from "./codes.ts";
import { friendStore } from "./friendStore.ts";
import { lockUsers } from "./userLock.ts";
import { uniqueViolation } from "./userStore.ts";

/** What giving up a seat left behind. */
export interface ReleasedSeat {
  room: Room;
  remaining: SeatedUser[];
  /** This release is the one that finished the lobby. */
  emptied: boolean;
  /** The player held the room before it. */
  wasHost: boolean;
}

/** `room` is the table of the live match the account is seated at. */
export type SeatedLive = { ok: false; reason: "seated_live"; room: Room };

/** `released`: the seats the same transaction gave up elsewhere. */
type SeatTaken = { ok: true; released: ReleasedSeat[] };

export type RoomOpening = (SeatTaken & { room: Room }) | SeatedLive;
/** `room_waiting`: a room the caller has not tried is waiting, so none was opened. */
export type QuickMatchOpening = RoomOpening | { ok: false; reason: "room_waiting" };
export type SeatReclaim = SeatTaken | SeatedLive;

export type SeatClaim =
  | (SeatTaken & { seatIndex: number; room: Room })
  | { ok: false; reason: "already_joined"; room: Room }
  | SeatedLive
  | { ok: false; reason: "no_room" | "not_waiting" | "full" | "held" | "not_public" | "empty" | "blocked" | "stays" };

/** A seat and the only user fields a roster shows: never the hash or the email. */
export type SeatedUser = RoomPlayer & { user: Pick<User, "id" | "username" | "figure"> };

export type StartClose =
  | { ok: true; room: Room; roster: SeatedUser[] }
  | { ok: false; reason: "no_room" | "not_host" | "not_waiting" }
  | { ok: false; reason: "refused"; roster: SeatedUser[] };

/** Seating, release and start each take this first, so none reads a roster another is changing. */
async function lockRoom(tx: Tx, roomId: string): Promise<Room | undefined> {
  const [room] = await tx.select().from(rooms).where(eq(rooms.id, roomId)).for("update");
  return room;
}

async function upsertSeatRow(tx: Tx, roomId: string, userId: string, seatIndex: number) {
  await tx
    .insert(roomPlayers)
    .values({ roomId, userId, seatIndex })
    .onConflictDoUpdate({
      target: [roomPlayers.roomId, roomPlayers.userId],
      set: { seatIndex: sql`excluded.seat_index` },
      setWhere: sql`${roomPlayers.seatIndex} is distinct from excluded.seat_index`,
    });
}

/** The roster read, with its columns named so no credential rides along (`tests/server/rosterColumns.test.ts`). */
export function seatedUsersQuery(tx: Tx | Database, roomId: string) {
  return tx
    .select({
      room_players: roomPlayers,
      user: { id: users.id, username: users.username, figure: users.figure },
    })
    .from(roomPlayers)
    .innerJoin(users, eq(roomPlayers.userId, users.id))
    .where(eq(roomPlayers.roomId, roomId))
    .orderBy(asc(roomPlayers.seatIndex));
}

async function seatedUsers(tx: Tx | Database, roomId: string): Promise<SeatedUser[]> {
  const rows = await seatedUsersQuery(tx, roomId);
  return rows.map((r) => ({ ...r.room_players, user: r.user }));
}

async function releaseSeatIn(tx: Tx, room: Room, userId: string): Promise<ReleasedSeat> {
  await tx
    .delete(roomPlayers)
    .where(and(eq(roomPlayers.roomId, room.id), eq(roomPlayers.userId, userId)));
  const remaining = await seatedUsers(tx, room.id);

  const { emptied, wasHost, set } = settleRelease(room, userId, remaining);
  if (!set) return { room, remaining, emptied, wasHost };
  const [updated] = await tx.update(rooms).set(set).where(eq(rooms.id, room.id)).returning();
  return { room: updated!, remaining, emptied, wasHost };
}

const matchStillRuns = sql<boolean>`(${rooms.status} = 'in_progress'
  or (${activeGames.roomId} is not null and (${activeGames.gameState}->'match'->>'matchOver') is distinct from 'true'))`;

/**
 * The account's seats outside `exceptRoomId`, but for those at a finished room whose table is gone:
 * such a row holds nothing. Between the rounds of a match `rooms.status` reads `finished` too, so
 * the persisted table is what says the match still runs.
 */
async function seatsElsewhere(tx: Tx | Database, userId: string, exceptRoomId: string | null) {
  return tx
    .select({ roomId: rooms.id, code: rooms.code, status: rooms.status, live: matchStillRuns, dealt: sql<boolean>`${activeGames.roomId} is not null` })
    .from(roomPlayers)
    .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
    .leftJoin(activeGames, eq(activeGames.roomId, rooms.id))
    .where(
      and(
        eq(roomPlayers.userId, userId),
        exceptRoomId === null ? undefined : ne(rooms.id, exceptRoomId),
        or(ne(rooms.status, "finished"), isNotNull(activeGames.roomId))
      )
    );
}

/** Always in id order and before any `room_players` row of theirs, or two transactions deadlock. */
async function lockRooms(tx: Tx | Database, ids: string[]): Promise<Room[]> {
  if (ids.length === 0) return [];
  return tx.select().from(rooms).where(inArray(rooms.id, ids)).orderBy(asc(rooms.id)).for("update");
}

interface OnlySeat {
  target: Room | undefined;
  live: Room | undefined;
  /** Gives up every other seat. Called once the claim is certain, so a refused one costs nothing. */
  releaseOthers(): Promise<ReleasedSeat[]>;
}

/**
 * One account, one seat: every seat claim starts here. The user's row lock makes two claims of one
 * account, from any two sockets or instances, take turns; the rooms it may change are locked after
 * it, in id order, so neither two accounts crossing between the same rooms nor a start of the room
 * being left can pass between the read and the release.
 */
async function lockForOnlySeat(tx: Tx, userId: string, targetRoomId: string | null): Promise<OnlySeat> {
  await lockUsers(tx, [userId]);
  const before = await seatsElsewhere(tx, userId, targetRoomId);
  const ids = before.map((s) => s.roomId);
  if (targetRoomId !== null) ids.push(targetRoomId);
  const locked = new Map((await lockRooms(tx, ids)).map((room) => [room.id, room]));
  const others = (before.length > 0 ? await seatsElsewhere(tx, userId, targetRoomId) : []).flatMap((s) => {
    const room = locked.get(s.roomId);
    return room ? [{ room, live: s.live }] : [];
  });
  return {
    target: targetRoomId === null ? undefined : locked.get(targetRoomId),
    live: others.find((s) => s.live)?.room,
    async releaseOthers() {
      const released: ReleasedSeat[] = [];
      for (const { room } of others) released.push(await releaseSeatIn(tx, room, userId));
      return released;
    },
  };
}

const QUICK_MATCH_PAGE = 20;
const QUICK_MATCH_LOCK_CLASS = 0x6d757271;

type RoomTable = typeof rooms;

const seatsTaken = (room: RoomTable) =>
  sql<number>`(select count(*) from ${roomPlayers} where ${roomPlayers.roomId} = ${room.id})`;

/** The order quick match offers rooms in, and so the one its waiting rooms merge towards. */
const offerTier = (room: RoomTable) =>
  sql<number>`case when ${room.autoStart} and not ${room.joinedByCode} then 0 when ${room.autoStart} then 1 else 2 end`;
const offerOrder = (room: RoomTable) => sql`(${offerTier(room)}, ${room.createdAt}, ${room.id})`;

/**
 * A quick match whose players may be moved to another: short of players, with nobody just invited to
 * it, and holding no two who chose each other by a code.
 */
const mayMerge = (holdMs: number) =>
  and(
    eq(rooms.visibility, "public"),
    eq(rooms.status, "waiting"),
    eq(rooms.autoStart, true),
    sql`${seatsTaken(rooms)} between 1 and ${rooms.maxPlayers} - 1`,
    sql`(not ${rooms.joinedByCode} or ${seatsTaken(rooms)} = 1)`,
    sql`not exists (select 1 from ${gameInvites} where ${gameInvites.roomId} = ${rooms.id}
      and ${gt(gameInvites.createdAt, new Date(now() - holdMs))})`
  );

interface RoomWanted {
  gameMode: "free_for_all" | "teams";
  maxPlayers: number;
}

/** `refused` is asked once the account's own rows are locked, and what it answers is why no room opens. */
async function openRoom<R extends { ok: false }>(
  hostUserId: string,
  opts: RoomWanted & { visibility?: RoomVisibility; autoStart?: boolean },
  refused: (tx: Tx) => Promise<R | null>
): Promise<RoomOpening | R> {
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      return await transaction(async (tx): Promise<RoomOpening | R> => {
        const seat = await lockForOnlySeat(tx, hostUserId, null);
        if (seat.live) return { ok: false, reason: "seated_live", room: seat.live };
        const refusal = await refused(tx);
        if (refusal) return refusal;
        const [room] = await tx.insert(rooms).values({
          code: generateRoomCode(),
          hostUserId,
          status: "waiting",
          gameMode: opts.gameMode,
          maxPlayers: opts.maxPlayers,
          visibility: opts.visibility ?? "private",
          autoStart: opts.autoStart ?? false,
          createdAt: new Date(now()),
        }).returning();
        if (!room) throw new Error("openRoom: insert returned no row");
        await tx.insert(roomPlayers).values({ roomId: room.id, userId: hostUserId, seatIndex: 0 });
        return { ok: true, room, released: await seat.releaseOthers() };
      });
    } catch (err) {
      if (uniqueViolation(err)?.includes("code") && attempt < 9) continue;
      throw err;
    }
  }
  throw new Error("Failed to generate a free room code");
}

const statusWrites = new Map<string, Promise<void>>();

/**
 * An object rather than bare exported functions:
 * `tests/integration/reconnect.test.ts` replaces `getRoomPlayers` with a
 * throwing stub to drive the failure paths, and an ES module's namespace is
 * sealed against exactly that.
 */
export const roomStore = {
  /**
   * Lets the unique constraint decide the code, the same way `createUser` does
   * for friend codes: between a check and an insert another caller can take
   * the code, so the insert asks the constraint and retries on the answer.
   *
   * The host takes seat 0 in the same transaction, so a room never exists
   * without the player who opened it, and gives up the account's other seat as
   * a claim does.
   */
  createRoom(
    hostUserId: string,
    opts: RoomWanted & { visibility?: RoomVisibility; autoStart?: boolean }
  ): Promise<RoomOpening> {
    return openRoom<never>(hostUserId, opts, async () => null);
  },

  /**
   * Opens a quick match only while none the caller has not `tried` is waiting. Openings of one mode
   * and size take turns, each seeing the rooms of those before it, or players pressing together
   * would each open one and wait alone.
   *
   * The turn is taken last and held for one read and the insert: nothing under it waits for another
   * lock or connection, so it cannot be part of a deadlock.
   */
  async openQuickMatch(userId: string, want: RoomWanted, tried: ReadonlySet<string>): Promise<QuickMatchOpening> {
    return openRoom(userId, { ...want, visibility: "public", autoStart: true }, async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(${QUICK_MATCH_LOCK_CLASS}, hashtext(current_schema() || ${`:${want.gameMode}:${want.maxPlayers}`}))`
      );
      for await (const id of this.findQuickMatchCandidates({ ...want, userId }, tx)) {
        if (!tried.has(id)) return { ok: false as const, reason: "room_waiting" as const };
      }
      return null;
    });
  },

  async getRoomByCode(code: string) {
    const [room] = await db().select().from(rooms).where(eq(rooms.code, code));
    return room;
  },

  async getRoomById(id: string) {
    const [room] = await db().select().from(rooms).where(eq(rooms.id, id));
    return room;
  },

  /**
   * Applied in the order issued for one room: a deal's unawaited `in_progress`
   * must not land after a later `finished`, which would leave the room neither
   * joinable nor dealt.
   */
  updateRoomStatus(roomId: string, status: "waiting" | "in_progress" | "finished"): Promise<void> {
    const write = (statusWrites.get(roomId) ?? Promise.resolve()).then(async () => {
      await db().update(rooms).set({ status }).where(eq(rooms.id, roomId));
    });
    const tail = write.catch(() => {});
    statusWrites.set(roomId, tail);
    void tail.then(() => {
      if (statusWrites.get(roomId) === tail) statusWrites.delete(roomId);
    });
    return write;
  },

  async updateRoomVisibility(roomId: string, visibility: RoomVisibility) {
    await db().update(rooms).set({ visibility }).where(eq(rooms.id, roomId));
  },

  async getRoomPlayers(roomId: string): Promise<SeatedUser[]> {
    return seatedUsers(db(), roomId);
  },

  /**
   * Closes the lobby to a start: host and status checked, roster read and the
   * room set `in_progress`, all under the row lock a claim or a release waits
   * on, so the roster dealt is the roster seated. `liveMatch` admits a room
   * still reading `in_progress` from the match that just ended.
   *
   * `renumber` closes gaps in the seat numbers, because an all-human engine
   * seats by roster position and a rejoin writes that position back.
   */
  async closeForStart(
    roomId: string,
    userId: string,
    opts: { liveMatch: boolean; renumber: boolean; admits: (roster: SeatedUser[]) => boolean }
  ): Promise<StartClose> {
    return transaction(async (tx): Promise<StartClose> => {
      const room = await lockRoom(tx, roomId);
      if (!room) return { ok: false, reason: "no_room" };
      const refused = startRefusal(room, userId, opts.liveMatch);
      if (refused) return { ok: false, reason: refused };
      const roster = await seatedUsers(tx, roomId);
      if (!opts.admits(roster)) return { ok: false, reason: "refused", roster };

      for (const [p, position] of opts.renumber ? renumbering(roster) : []) {
        await tx.update(roomPlayers).set({ seatIndex: position }).where(and(eq(roomPlayers.roomId, roomId), eq(roomPlayers.userId, p.userId)));
        p.seatIndex = position;
      }
      const [closed] = await tx
        .update(rooms)
        .set({ status: "in_progress" })
        .where(eq(rooms.id, roomId))
        .returning();
      return { ok: true, room: closed!, roster };
    });
  },

  /**
   * Frees a seat and settles who holds the room: a lobby left empty is
   * finished, and otherwise a host who is no longer seated hands it to the
   * lowest seat.
   */
  async releaseSeat(roomId: string, userId: string): Promise<ReleasedSeat | null> {
    return transaction(async (tx) => {
      const room = await lockRoom(tx, roomId);
      return room ? releaseSeatIn(tx, room, userId) : null;
    });
  },

  /** The room of the running match the account is seated at, `roomId` aside. A read alone: it claims nothing. */
  async liveSeatElsewhere(userId: string, roomId: string): Promise<Room | undefined> {
    const live = (await seatsElsewhere(db(), userId, roomId)).find((s) => s.live);
    return live && this.getRoomById(live.roomId);
  },

  /**
   * The code of the running match each of the account's friends sits at, but for a friend who refuses
   * it, a table the account sits at itself, and one where a block stands between it and anybody seated.
   */
  async friendsMatches(userId: string): Promise<Map<string, string>> {
    const seated = alias(roomPlayers, "seated");
    const rows = await db()
      .select({ friendId: friends.friendUserId, code: rooms.code })
      .from(friends)
      .innerJoin(users, and(eq(users.id, friends.friendUserId), eq(users.friendsMayWatch, true)))
      .innerJoin(roomPlayers, eq(roomPlayers.userId, friends.friendUserId))
      .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
      .innerJoin(activeGames, eq(activeGames.roomId, rooms.id))
      .where(
        and(
          eq(friends.userId, userId),
          eq(friends.status, "accepted"),
          matchStillRuns,
          notExists(
            db()
              .select({ one: sql`1` })
              .from(seated)
              .leftJoin(
                userBlocks,
                or(
                  and(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, seated.userId)),
                  and(eq(userBlocks.blockerId, seated.userId), eq(userBlocks.blockedId, userId))
                )
              )
              .where(and(eq(seated.roomId, rooms.id), or(eq(seated.userId, userId), isNotNull(userBlocks.blockerId))))
          )
        )
      );
    return new Map(rows.map(({ friendId, code }) => [friendId, code]));
  },

  /** The seat the account can go back to: in a running match before a waiting room, and none at a match that is over. */
  async heldSeat(userId: string): Promise<HeldSeat | null> {
    const seats = await seatsElsewhere(db(), userId, null);
    // A room a restart stranded `in_progress` has no table to go back to.
    const held = seats.find((s) => s.live && s.dealt) ?? seats.find((s) => s.status === "waiting");
    return held ? { roomId: held.roomId, code: held.code, live: held.live } : null;
  },

  /** The room holding the seat a player names by `roomId`: that one, or the one a merge has moved them to since. */
  async seatedRoom(roomId: string, userId: string): Promise<Room | undefined> {
    const [seat] = await db()
      .select({ room: rooms })
      .from(roomPlayers)
      .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
      .where(and(eq(roomPlayers.userId, userId), or(eq(roomPlayers.roomId, roomId), sql`${roomId} = any(${roomPlayers.movedFrom})`)))
      .orderBy(desc(eq(roomPlayers.roomId, roomId)))
      .limit(1);
    return seat?.room;
  },

  /**
   * Records the seat a player is about to take back from the bot that has it, on a claim's terms:
   * a live seat elsewhere refuses it, a waiting one is given up.
   */
  async reclaimRoomSeat(roomId: string, userId: string, seatIndex: number): Promise<SeatReclaim> {
    return transaction(async (tx): Promise<SeatReclaim> => {
      const seat = await lockForOnlySeat(tx, userId, roomId);
      if (seat.live) return { ok: false, reason: "seated_live", room: seat.live };
      await upsertSeatRow(tx, roomId, userId, seatIndex);
      return { ok: true, released: await seat.releaseOthers() };
    });
  },

  /**
   * Puts back what `releaseSeat` took from a player whose seat a rejoin
   * reclaimed while the release was in flight: the row, and the room when
   * they held it.
   */
  async restoreSeat(roomId: string, userId: string, seatIndex: number, host: boolean) {
    await transaction(async (tx) => {
      if (!(await lockRoom(tx, roomId))) return;
      await upsertSeatRow(tx, roomId, userId, seatIndex);
      if (host) await tx.update(rooms).set({ hostUserId: userId }).where(eq(rooms.id, roomId));
    });
  },

  /**
   * Idempotent seat write — inserting unconditionally on every reconnect
   * would grow room_players without bound and corrupt the seat -> hand
   * mapping on the next rematch.
   */
  async upsertRoomPlayer(roomId: string, userId: string, seatIndex: number) {
    await transaction((tx) => upsertSeatRow(tx, roomId, userId, seatIndex));
  },

  /**
   * Seats a player, giving up the seat they hold in another lobby and refusing
   * while a match they are seated in runs (`lockForOnlySeat`).
   *
   * Under a row lock on the room, so two simultaneous joins
   * cannot race into the same seat — and so the invites the hold is read from
   * cannot change between the read and the insert. With `matchmaking`, quick-match's
   * own filters are asked again here, because its candidate list was read without
   * the lock; so is its block check, which two blocked players arriving together
   * would otherwise both pass.
   *
   * Any other claim marks the room `joinedByCode`.
   *
   * `from` is the quick match the player is moved out of, asked again under the lock whether it may
   * still give them up: it can have filled since.
   */
  async claimRoomSeat(
    roomId: string,
    userId: string,
    holdMs: number,
    { matchmaking = false, from }: { matchmaking?: boolean; from?: string } = {}
  ): Promise<SeatClaim> {
    return transaction(async (tx): Promise<SeatClaim> => {
      const seat = await lockForOnlySeat(tx, userId, roomId);
      const room = seat.target;
      if (!room) return { ok: false, reason: "no_room" };
      if (room.status !== "waiting") return { ok: false, reason: "not_waiting" };
      if (matchmaking && room.visibility !== "public") return { ok: false, reason: "not_public" };

      const seated = await tx
        .select()
        .from(roomPlayers)
        .where(eq(roomPlayers.roomId, roomId));

      if (seated.some((p) => p.userId === userId))
        return { ok: false, reason: "already_joined", room };
      if (seat.live) return { ok: false, reason: "seated_live", room: seat.live };
      if (matchmaking && seated.length === 0) return { ok: false, reason: "empty" };
      if (seated.length >= room.maxPlayers) return { ok: false, reason: "full" };
      if (matchmaking && (await friendStore.blockedAmong(userId, seated.map((p) => p.userId), tx)))
        return { ok: false, reason: "blocked" };

      let movedFrom: string[] | null = null;
      if (from !== undefined) {
        const [still] = await tx
          .select({ movedFrom: roomPlayers.movedFrom })
          .from(rooms)
          .innerJoin(roomPlayers, and(eq(roomPlayers.roomId, rooms.id), eq(roomPlayers.userId, userId)))
          .where(and(eq(rooms.id, from), mayMerge(holdMs)));
        if (!still) return { ok: false, reason: "stays" };
        movedFrom = [...(still.movedFrom ?? []), from];
      }

      const invites = await tx
        .select({
          inviterId: gameInvites.inviterId,
          inviteeId: gameInvites.inviteeId,
          createdAt: gameInvites.createdAt,
        })
        .from(gameInvites)
        .where(eq(gameInvites.roomId, roomId))
        .orderBy(gameInvites.createdAt, gameInvites.id);

      const seatIndex = seatForClaim({
        room,
        seated,
        invites,
        now: now(),
        holdMs,
        userId,
      });
      if (seatIndex === null) return { ok: false, reason: "held" };

      await tx.insert(roomPlayers).values({ roomId, userId, seatIndex, movedFrom });
      const [marked] = !matchmaking && !room.joinedByCode
        ? await tx.update(rooms).set({ joinedByCode: true }).where(eq(rooms.id, roomId)).returning()
        : [room];
      return { ok: true, seatIndex, room: marked!, released: await seat.releaseOthers() };
    });
  },

  /**
   * Which seats this room is holding, for whom, and until when — the room has
   * to say a seat is held and for whom, or the hold reads as the room being
   * broken.
   */
  async getRoomSeatHolds(
    room: SeatingRoom & { id: string },
    seated: readonly SeatedPlayer[],
    holdMs: number
  ): Promise<(SeatHold & { username: string })[]> {
    const invites: (SeatInvite & { username: string })[] = await db()
      .select({
        inviterId: gameInvites.inviterId,
        inviteeId: gameInvites.inviteeId,
        createdAt: gameInvites.createdAt,
        username: users.username,
      })
      .from(gameInvites)
      .innerJoin(users, eq(gameInvites.inviteeId, users.id))
      .where(eq(gameInvites.roomId, room.id))
      .orderBy(gameInvites.createdAt, gameInvites.id);

    const nameOf = new Map(invites.map((i) => [i.inviteeId, i.username]));
    return heldSeats({
      room,
      seated,
      invites,
      now: now(),
      holdMs,
    }).map((hold) => ({ ...hold, username: nameOf.get(hold.inviteeId) ?? "" }));
  },

  /**
   * The rooms quick match may seat this player in: those whose match can still
   * count for the ladder, then its other rooms, then the ones a player opened.
   * Within each oldest first, so the fullest room fills before four arrivals
   * open four rooms. An empty room is
   * not one: its row outlived the write that should have closed it, and its
   * host is gone.
   *
   * A plain read: `claimRoomSeat` locks and re-checks each candidate, so one
   * that changed since is a refused claim, not a wrong seat. Read a page at a
   * time, the next only once the caller has missed every room of the last:
   * seat holds are `claimRoomSeat`'s to judge, so a page can be all refusals.
   *
   * `aheadOf` keeps the rooms offered before that one.
   */
  async *findQuickMatchCandidates(
    want: RoomWanted & { userId: string; aheadOf?: string },
    on: Tx | Database = db()
  ): AsyncGenerator<string> {
    const own = alias(rooms, "own");
    const callerSeated = on
      .select({ one: sql`1` })
      .from(roomPlayers)
      .where(and(eq(roomPlayers.roomId, rooms.id), eq(roomPlayers.userId, want.userId)));
    const age = sql`${rooms.createdAt}`;
    const tier = offerTier(rooms);
    let after: { tier: number; age: string; id: string } | undefined;
    for (;;) {
      const page = await on
        .select({ id: rooms.id, tier, age: sql<string>`${age}::text` })
        .from(rooms)
        .where(
          and(
            eq(rooms.visibility, "public"),
            eq(rooms.status, "waiting"),
            eq(rooms.gameMode, want.gameMode),
            eq(rooms.maxPlayers, want.maxPlayers),
            sql`${seatsTaken(rooms)} between 1 and ${rooms.maxPlayers} - 1`,
            sql`not exists (${callerSeated})`,
            want.aheadOf === undefined ? undefined : sql`exists (select 1 from ${rooms} own where ${own.id} = ${want.aheadOf} and ${offerOrder(rooms)} < ${offerOrder(own as unknown as RoomTable)})`,
            after && sql`(${tier}, ${age}, ${rooms.id}) > (${after.tier}::int, ${after.age}::timestamp, ${after.id})`
          )
        )
        .orderBy(tier, age, rooms.id)
        .limit(QUICK_MATCH_PAGE);
      for (const row of page) yield row.id;
      if (page.length < QUICK_MATCH_PAGE) return;
      after = page[page.length - 1];
    }
  },

  /**
   * The waiting quick matches that could move their players into one offered before them, oldest
   * first. Always towards the earlier room, so no two swap their players.
   */
  async roomsToMerge(holdMs: number): Promise<(RoomWanted & { id: string })[]> {
    const ahead = alias(rooms, "ahead");
    return db()
      .select({ id: rooms.id, gameMode: rooms.gameMode, maxPlayers: rooms.maxPlayers })
      .from(rooms)
      .where(
        and(
          mayMerge(holdMs),
          sql`exists (select 1 from ${rooms} ahead where ${and(
            eq(ahead.visibility, "public"),
            eq(ahead.status, "waiting"),
            eq(ahead.gameMode, rooms.gameMode),
            eq(ahead.maxPlayers, rooms.maxPlayers),
            sql`${seatsTaken(ahead as unknown as RoomTable)} between 1 and ${ahead.maxPlayers} - 1`,
            sql`${offerOrder(ahead as unknown as RoomTable)} < ${offerOrder(rooms)}`
          )})`
        )
      )
      .orderBy(asc(rooms.createdAt), asc(rooms.id));
  },

  /** The account's row, then every room it hosts or sits in: a seat claim's order, for a transaction that ends the account. */
  async lockAccountRooms(tx: Tx, userId: string): Promise<void> {
    await lockUsers(tx, [userId]);
    const hosted = await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.hostUserId, userId));
    const seated = await tx.select({ id: roomPlayers.roomId }).from(roomPlayers).where(eq(roomPlayers.userId, userId));
    await lockRooms(tx, [...new Set([...hosted, ...seated].map((r) => r.id))]);
  },

  /**
   * `room_players` has no cascade, so its rows go before the rooms they name. A table row still
   * holding unapplied results stays, for its commit. Returns how many rooms went.
   */
  async purgeRooms(tx: Tx | Database, ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    await lockRooms(tx, ids);
    await tx.delete(roomPlayers).where(inArray(roomPlayers.roomId, ids));
    await tx.delete(activeGames).where(and(inArray(activeGames.roomId, ids), activeGameSettled));
    const gone = await tx.delete(rooms).where(inArray(rooms.id, ids)).returning({ id: rooms.id });
    return gone.length;
  },
};
