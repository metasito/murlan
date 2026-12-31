import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { ADMIN_ENTRY_LINK_TTL_MS, mintAuthToken } from "../../server/http/authTokens.ts";
import { db } from "../../server/store/db.ts";
import { users } from "../../shared/schema.ts";

/** Makes `userId` an administrator and opens /admin to the session in `cookie`, as following its mailed link does. */
export async function openAdmin(server: { url: string }, { userId, cookie }: { userId: string; cookie: string }): Promise<void> {
  await db().update(users).set({ isAdmin: true, emailVerifiedAt: new Date() }).where(eq(users.id, userId));
  const token = await mintAuthToken(userId, "admin_entry", ADMIN_ENTRY_LINK_TTL_MS);
  const res = await fetch(`${server.url}/admin/enter?token=${token}`, { headers: { cookie }, redirect: "manual" });
  assert.equal(res.status, 303, await res.text());
}
