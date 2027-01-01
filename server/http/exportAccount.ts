// A player's own copy of what the service holds about them (GDPR access and portability): every
// row that names the account, by table. Another player appears by username only, never by id,
// email or anything they keep to themselves.
import { eq, getTableColumns, or } from "drizzle-orm";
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
  errorGroups,
  errorGroupUsers,
  bugReports,
  userAchievements,
  roundReplays,
  userRatings,
  pushTokens,
  webPushSubscriptions,
  userBlocks,
  playerReports,
} from "../../shared/schema.ts";
import { unpackMoveLog } from "../../shared/persistedEnvelope.ts";
import type { AccountExportDto } from "../../shared/http.ts";
import { isBotSeatKey } from "../../lib/game/botSeat.ts";
import { namesOf } from "../game/userNames.ts";
import { replaysNaming } from "../game/replays.ts";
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
    .select({ roomCode: rooms.code, seatIndex: roomPlayers.seatIndex })
    .from(roomPlayers)
    .innerJoin(rooms, eq(rooms.id, roomPlayers.roomId))
    .where(eq(roomPlayers.userId, userId));
}

/** That Apple is linked is the player's data; the token is a secret, and Apple's id for them only the server reads. */
async function userRows(userId: string): Promise<Rows> {
  const rows = await own(users, users.id, "password", "appleRefreshToken")(userId);
  return rows.map(({ appleSub, ...row }) => ({ ...row, appleLinked: appleSub !== null }));
}

/** A bot is "bot"; an account deleted since, or a seat erased by a deletion, is null. */
async function historyRows(userId: string): Promise<Rows> {
  const rows = await own(roundHistory, roundHistory.userId, "id", "userId")(userId);
  const names = await namesOf(rows.flatMap((r) => r.opponents as string[]));
  return rows.map((r) => ({
    ...r,
    opponents: (r.opponents as string[]).map((id) => (isBotSeatKey(id) ? "bot" : (names.get(id) ?? null))),
  }));
}

async function blockRows(userId: string): Promise<Rows> {
  const rows = await db()
    .select({ blockedId: userBlocks.blockedId, createdAt: userBlocks.createdAt })
    .from(userBlocks)
    .where(eq(userBlocks.blockerId, userId));
  const names = await namesOf(rows.map((r) => r.blockedId));
  return rows.map((r) => ({ username: names.get(r.blockedId) ?? null, createdAt: r.createdAt }));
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
    .where(replaysNaming(userId));
  return rows.map((r) => ({
    ...r,
    seats: r.seats.map((s) => ({ seatIndex: s.seatIndex, name: s.name })),
    moves: unpackMoveLog(r.moves),
  }));
}

/** What failed is said in the error's own words; its text names nobody (`serverErrors.ts`). */
function serverErrorRows(userId: string): Promise<Rows> {
  return db()
    .select({ message: errorGroups.message, count: errorGroupUsers.count, lastSeen: errorGroupUsers.lastSeen })
    .from(errorGroupUsers)
    .leftJoin(errorGroups, eq(errorGroups.fingerprint, errorGroupUsers.fingerprint))
    .where(eq(errorGroupUsers.userId, userId));
}

/** Keyed by table name: `tests/server/accountExportCoverage.test.ts` holds every table naming an account to a key here or in NOT_EXPORTED. */
export const EXPORT_SECTIONS: Record<string, (userId: string) => Promise<Rows>> = {
  users: userRows,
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
  web_push_subscriptions: own(webPushSubscriptions, webPushSubscriptions.userId, "userId", "p256dh", "auth"),
  client_errors: own(clientErrors, clientErrors.userId, "id", "userId"),
  error_group_users: serverErrorRows,
  bug_reports: own(bugReports, bugReports.userId, "id", "userId"),
  user_blocks: blockRows,
  player_reports: own(playerReports, playerReports.reporterId, "id", "reporterId", "reportedId", "mailedAt"),
};

/** A whole table, or `table.column` for the rows an exported table holds about the caller under that column. */
export const NOT_EXPORTED: Record<string, string> = {
  auth_tokens:
    "Holds only a hash of an outstanding email code or download link, which cannot be turned back into it, and is deleted minutes after it expires.",
  "user_blocks.blocked_id":
    "A block against the caller is the other player's, and a blocked player is never told they were blocked.",
  "player_reports.reported_id":
    "A report about the caller is the reporter's: handing it over would tell the reported player who reported them and what they said.",
};

export async function exportAccount(userId: string): Promise<AccountExportDto> {
  const tables: AccountExportDto["tables"] = {};
  for (const [name, read] of Object.entries(EXPORT_SECTIONS)) tables[name] = await read(userId);
  return { exportedAt: new Date(now()).toISOString(), tables };
}
