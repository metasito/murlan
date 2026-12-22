import { inArray } from "drizzle-orm";
import { db } from "../store/db.ts";
import { users } from "../../shared/schema.ts";
import { isBotSeatKey } from "../../lib/game/botSeat.ts";

/** Display names for the seats given, skipping a bot, a deleted account (`""`) and any that no longer exist. */
export async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id) => id !== "" && !isBotSeatKey(id)))];
  if (unique.length === 0) return new Map();
  const rows = await db()
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, r.username]));
}
