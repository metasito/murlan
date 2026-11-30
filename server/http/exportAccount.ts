// A player's own copy of what the service holds about them (GDPR access and portability): every
// row that names the account, by table. Another player appears by username only, never by id,
// email or anything they keep to themselves.
import { eq, getTableColumns, or, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "../store/db.ts";
import {
  users,
  rooms,
  roomPlayers,
  friends,
  gameInvites,
  userStats,
  roundHistory,
  clientErrors,
  bugReports,
  events,
  userAchievements,
  roundReplays,
  userRatings,
  pushTokens,
} from "../../shared/schema.ts";
import type { AccountExportDto } from "../../shared/http.ts";
import { isBotSeatKey } from "../../lib/game/botSeat.ts";
import { namesOf } from "../game/userNames.ts";
import { now } from "./clock.ts";

type Rows = Record<string, unknown>[];

function columnsWithout(table: PgTable, ...hidden: string[]): Record<string, PgColumn> {
  const columns = { ...getTableColumns(table) } as Record<string, PgColumn>;
  for (const key of hidden) delete columns[key];
  return columns;
}

/** The table's rows whose `owner` column is the caller, without the columns only the server reads. */
function own(table: PgTable, owner: PgColumn, ...hidden: string[]) {
  return (userId: string): Promise<Rows> =>
    db().select(columnsWithout(table, ...hidden)).from(table).where(eq(owner, userId));
}

async function friendRows(userId: string): Promise<Rows> {
  const rows = await db()
    .select({ userId: friends.userId, friendUserId: friends.friendUserId, status: friends.status, createdAt: friends.createdAt })
    .from(friends)
    .where(or(eq(friends.userId, userId), eq(friends.friendUserId, userId)));
  const other = (r: (typeof rows)[number]) => (r.userId === userId ? r.friendUserId : r.userId);
  const names = await namesOf(rows.map(other));
  return rows.map((r) => ({
    username: names.get(other(r)) ?? null,
    direction: r.userId === userId ? "sent" : "received",
    status: r.status,
    createdAt: r.createdAt,
  }));
}

async function inviteRows(userId: string): Promise<Rows> {
  const rows = await db()
    .select({ inviterId: gameInvites.inviterId, inviteeId: gameInvites.inviteeId, roomCode: rooms.code, createdAt: gameInvites.createdAt })
    .from(gameInvites)
    .innerJoin(rooms, eq(rooms.id, gameInvites.roomId))
    .where(or(eq(gameInvites.inviterId, userId), eq(gameInvites.inviteeId, userId)));
  const other = (r: (typeof rows)[number]) => (r.inviterId === userId ? r.inviteeId : r.inviterId);
  const names = await namesOf(rows.map(other));
  return rows.map((r) => ({
    username: names.get(other(r)) ?? null,
    direction: r.inviterId === userId ? "sent" : "received",
    roomCode: r.roomCode,
    createdAt: r.createdAt,
  }));
}

function seatRows(userId: string): Promise<Rows> {
  return db()
    .select({ roomCode: rooms.code, seatIndex: roomPlayers.seatIndex, team: roomPlayers.team })
    .from(roomPlayers)
    .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
    .where(eq(roomPlayers.userId, userId));
}

/** A bot is "bot"; an account deleted since, or a seat erased by a deletion, is null. */
async function historyRows(userId: string): Promise<Rows> {
  const rows = await own(roundHistory, roundHistory.userId, "id", "userId")(userId);
  const ids = rows.flatMap((r) => (r.opponents as string[]).filter((id) => id !== "" && !isBotSeatKey(id)));
  const names = await namesOf(ids);
  return rows.map((r) => ({
    ...r,
    opponents: (r.opponents as string[]).map((id) => (isBotSeatKey(id) ? "bot" : (names.get(id) ?? null))),
  }));
}

async function replayRows(userId: string): Promise<Rows> {
  const rows = await db()
    .select({
      finishedAt: roundReplays.finishedAt,
      gameMode: roundReplays.gameMode,
      seats: roundReplays.seats,
      moves: roundReplays.moves,
      opening: roundReplays.opening,
      finishingOrder: roundReplays.finishingOrder,
    })
    .from(roundReplays)
    .where(sql`${roundReplays.playerIds} @> ${JSON.stringify([userId])}::jsonb`);
  return rows.map((r) => ({ ...r, seats: r.seats.map((s) => ({ seatIndex: s.seatIndex, name: s.name })) }));
}

/** Keyed by table name: `tests/server/accountExportCoverage.test.ts` holds every table naming an account to a key here or in NOT_EXPORTED. */
export const EXPORT_SECTIONS: Record<string, (userId: string) => Promise<Rows>> = {
  users: own(users, users.id, "password"),
  friends: friendRows,
  game_invites: inviteRows,
  rooms: own(rooms, rooms.hostUserId, "id", "hostUserId"),
  room_players: seatRows,
  user_stats: own(userStats, userStats.userId, "userId"),
  user_ratings: own(userRatings, userRatings.userId, "userId"),
  user_achievements: own(userAchievements, userAchievements.userId, "userId"),
  round_history: historyRows,
  round_replays: replayRows,
  push_tokens: own(pushTokens, pushTokens.userId, "userId"),
  events: own(events, events.userId, "id", "userId"),
  client_errors: own(clientErrors, clientErrors.userId, "id", "userId"),
  bug_reports: own(bugReports, bugReports.userId, "id", "userId"),
};

export const NOT_EXPORTED: Record<string, string> = {
  auth_tokens:
    "Holds only a hash of an outstanding email code, which cannot be turned back into the code, and is deleted minutes after the code expires.",
};

export async function exportAccount(userId: string): Promise<AccountExportDto> {
  const tables: AccountExportDto["tables"] = {};
  for (const [name, read] of Object.entries(EXPORT_SECTIONS)) tables[name] = await read(userId);
  return { exportedAt: new Date(now()).toISOString(), tables };
}
