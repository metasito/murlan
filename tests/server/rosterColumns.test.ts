// tests/server/rosterColumns.test.ts — the room roster never reads a credential.
//
// `seatedUsers` joined the whole `users` row into every roster — password hash
// and email included — for consumers that read only the username. Defence in
// depth: what is never selected cannot leak into a payload, a log line, or a
// future roster consumer that spreads the row.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/pg-proxy";
import { seatedUsersQuery } from "../../server/store/roomStore.ts";

test("the roster query selects the seat and the username, and no credential column", () => {
  const db = drizzle(async () => ({ rows: [] }));
  const { sql } = seatedUsersQuery(db as never, "room-1").toSQL();
  assert.match(sql, /"username"/, "the roster still names its players");
  assert.match(sql, /"seat_index"/);
  assert.doesNotMatch(sql, /"password"/, `roster query reads the password hash: ${sql}`);
  assert.doesNotMatch(sql, /"email"/, `roster query reads the email: ${sql}`);
  assert.doesNotMatch(sql, /"friend_code"|"is_admin"/, `roster query reads more than it shows: ${sql}`);
});
