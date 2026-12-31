import assert from "node:assert/strict";
import type { TestServer } from "./testServer.ts";
import { ADMIN_ENTRY_LINK_TTL_MS, mintAuthToken } from "../../server/http/authTokens.ts";

/** Makes `userId` an administrator and opens /admin to the session in `cookie`, as following its mailed link does. */
export async function openAdmin(server: TestServer, { userId, cookie }: { userId: string; cookie: string }): Promise<void> {
  await server.query(`UPDATE "${server.schema}".users SET is_admin = true, email_verified_at = now() WHERE id = $1`, [userId]);
  const token = await mintAuthToken(userId, "admin_entry", ADMIN_ENTRY_LINK_TTL_MS);
  const res = await fetch(`${server.url}/admin/enter?token=${token}`, { headers: { cookie }, redirect: "manual" });
  assert.equal(res.status, 303, await res.text());
}
