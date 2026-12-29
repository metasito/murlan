// The quick-match lookup is planned on the partial index over open rooms, not on the whole table.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startTestServer, hasDatabase, skipMessage, type TestServer } from "../helpers/testServer.ts";
import { register } from "../helpers/client.ts";
import { indexNodes, recordStatements } from "../helpers/statements.ts";
import { pool } from "../../server/store/db.ts";
import { roomStore } from "../../server/store/roomStore.ts";

const ROWS = 20_000;

describe("the open-rooms plan", { skip: hasDatabase() ? false : skipMessage() }, () => {
  let server: TestServer;
  before(async () => {
    server = await startTestServer();
    const { user } = await register(server, "skipscan");
    await server.query(
      `INSERT INTO rooms (code, host_user_id, status, game_mode, visibility)
       SELECT lpad(to_hex(i), 6, '0'), $2, (CASE WHEN i % 100 = 0 THEN 'waiting' ELSE 'finished' END)::room_status,
         (CASE WHEN i % 5 = 0 THEN 'teams' ELSE 'free_for_all' END)::game_mode_type,
         (CASE WHEN i % 2 = 0 THEN 'public' ELSE 'private' END)::room_visibility
       FROM generate_series(1, $1::int) i`,
      [ROWS, user.id]
    );
    await server.query("ANALYZE rooms");
  });
  after(async () => { if (server) await server.stop(); });

  test("the open-rooms lookup is planned on rooms_open_idx", async (t) => {
    const seen = recordStatements(t);
    await roomStore.findQuickMatchCandidates({ userId: randomUUID(), gameMode: "teams", maxPlayers: 4 }).next();
    t.mock.restoreAll();
    const statement = seen.find((s) => /from "rooms"/.test(s.text));
    assert.ok(statement, "the lookup sent nothing");
    const { rows } = await pool().query(`EXPLAIN (FORMAT JSON) ${statement.text}`, statement.values);
    const used = indexNodes(rows).map((node) => node["Index Name"]);
    assert.ok(used.includes("rooms_open_idx"), JSON.stringify(used));
  });
});
