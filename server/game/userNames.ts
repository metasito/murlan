import { inArray } from "drizzle-orm";
import { db } from "../store/db.ts";
import { users, type User } from "../../shared/schema.ts";
import { isBotSeatKey } from "../../lib/game/botSeat.ts";

/** What the seats given are shown as, skipping a bot, a deleted account (`""`) and any that no longer exist. */
export async function shownAs(ids: string[]): Promise<Map<string, Pick<User, "username" | "figure">>> {
  const unique = [...new Set(ids.filter((id) => id !== "" && !isBotSeatKey(id)))];
  if (unique.length === 0) return new Map();
  const rows = await db()
    .select({ id: users.id, username: users.username, figure: users.figure })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, r]));
}

export async function namesOf(ids: string[]): Promise<Map<string, string>> {
  return new Map([...(await shownAs(ids))].map(([id, { username }]) => [id, username]));
}
