import { eq, or, sql } from "drizzle-orm";
import { transaction } from "../store/db.ts";
import { roomStore } from "../store/roomStore.ts";
import {
  accountDeletions,
  users,
  rooms,
  roomPlayers,
  friends,
  roundHistory,
  roundReplays,
} from "../../shared/schema.ts";
import { replaysNaming } from "../game/replays.ts";
import { ERASED_SEAT } from "../game/replayShape.ts";
import { track } from "../shared/inFlight.ts";
import { revokeAppleToken } from "./appleTokens.ts";

/**
 * Apple requires in-app account deletion to actually work. Every row that
 * references users.id has to go, or the final DELETE trips a foreign key and
 * the endpoint 500s: friends (both directions), room_players, the rooms this
 * user hosts (plus their players and any persisted game), and the sessions.
 *
 * All of it in one transaction, which is why it writes the rows itself or hands
 * the store its `tx`, rather than calling a store method that opens its own.
 */
export async function deleteUser(userId: string): Promise<string[]> {
  const { roomIds, appleToken } = await transaction(async (tx) => {
    await roomStore.lockAccountRooms(tx, userId);
    await tx
      .delete(friends)
      .where(or(eq(friends.userId, userId), eq(friends.friendUserId, userId)));

    const seated = await tx
      .delete(roomPlayers)
      .where(eq(roomPlayers.userId, userId))
      .returning({ roomId: roomPlayers.roomId });

    const hosted = await tx
      .select({ id: rooms.id })
      .from(rooms)
      .where(eq(rooms.hostUserId, userId));

    await roomStore.purgeRooms(tx, hosted.map((r) => r.id));

    // Every other table that names a user carries a foreign key that cascades
    // (player_reports.reported_id sets null instead, so a report outlives the
    // account it is about), but for two jsonb columns. round_history.opponents is another player's row:
    // the id becomes "", keeping its position, which the history view reads
    // as a seat it cannot name. A round committed later writes both as here (`commitRoundResults`).
    await tx
      .update(roundHistory)
      .set({
        opponents: sql`(SELECT jsonb_agg(
            CASE WHEN opponent = to_jsonb(${userId}::text) THEN '""'::jsonb ELSE opponent END
            ORDER BY position)
          FROM jsonb_array_elements(${roundHistory.opponents}) WITH ORDINALITY AS o(opponent, position))`,
      })
      .where(sql`${roundHistory.opponents} @> ${JSON.stringify([userId])}::jsonb`);

    // round_replays: a replay belongs to up to four players, so it
    // holds their ids and display names inside jsonb instead. Deleting the
    // rows outright would take other players' replays with it, so a replay
    // nobody else is left to open is removed, and the departing player is
    // erased from the rest — id and name both out of the seat.
    const named = replaysNaming(userId);

    await tx.delete(roundReplays).where(sql`${named} AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(${roundReplays.seats}) AS s(seat) WHERE seat->>'userId' <> ${userId})`);
    await tx
      .update(roundReplays)
      .set({
        seats: sql`(SELECT coalesce(jsonb_agg(
            CASE WHEN seat->>'userId' = ${userId} OR seat->>'vacatedBy' = ${userId}
              THEN seat || ${JSON.stringify(ERASED_SEAT)}::jsonb
              ELSE seat END
            ORDER BY position), '[]'::jsonb)
          FROM jsonb_array_elements(${roundReplays.seats}) WITH ORDINALITY AS s(seat, position))`,
      })
      .where(named);

    await tx.execute(
      sql`DELETE FROM session WHERE sess->>'userId' = ${userId}`
    );

    const [deleted] = await tx.delete(users).where(eq(users.id, userId)).returning({ appleToken: users.appleRefreshToken });
    if (deleted) await tx.insert(accountDeletions).values({ userId });
    return { roomIds: seated.map((r) => r.roomId), appleToken: deleted?.appleToken };
  });
  if (appleToken) void track(revokeAppleToken(appleToken, userId));
  return roomIds;
}
