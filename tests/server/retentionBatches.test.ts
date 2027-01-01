// How far one retention pass goes: batch after batch while a backlog is left, and no further. What each
// statement selects is tests/integration/retentionBatches.test.ts's and staleRoomPrune.test.ts's.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { lt } from "drizzle-orm";
import { db, openDatabase } from "../../server/store/db.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { deleteInBatches, pruneExpiredSessions, pruneStaleRooms } from "../../server/game/retention.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { clientErrors } from "../../shared/schema.ts";
import { emptyDatabase } from "../helpers/emptyDatabase.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { scraped } from "../helpers/scrape.ts";

openDatabase();

/** Answers each statement in turn with one of `answers`, then with no rows. */
function answering(t: TestContext, answers: { rows?: { id: string }[]; rowCount?: number }[]) {
  emptyDatabase(t);
  let asked = 0;
  t.mock.method(db(), "execute", async () => ({ rows: [], rowCount: 0, ...answers[asked++] }));
  return { asked: () => asked };
}

const PRUNES = {
  "an aged table": (batch: number, most: number) => deleteInBatches(clientErrors, lt(clientErrors.occurredAt, new Date()), batch, most),
  "expired sessions": pruneExpiredSessions,
};

for (const [what, prune] of Object.entries(PRUNES)) {
  test(`${what}: full batches are followed by another, a short one ends the pass`, async (t) => {
    const { asked } = answering(t, [{ rowCount: 10 }, { rowCount: 10 }, { rowCount: 3 }, { rowCount: 10 }]);
    assert.equal(await prune(10, 20), 23);
    assert.equal(asked(), 3);
  });

  test(`${what}: a backlog longer than one pass is left to the next`, async (t) => {
    const { asked } = answering(t, Array(9).fill({ rowCount: 10 }));
    assert.equal(await prune(10, 4), 40);
    assert.equal(asked(), 4);
  });
}

test("the sessions counted as pruned are the ones deleted", async (t) => {
  answering(t, [{ rowCount: 10 }, { rowCount: 3 }]);
  const before = await scraped("sessions_pruned_total");
  await pruneExpiredSessions(10, 20);
  assert.equal((await scraped("sessions_pruned_total")) - before, 13);
});

const PAGE = 500;
const page = (name: string, length: number) => Array.from({ length }, (_, i) => ({ id: `${name}-${i}` }));

function purging(t: TestContext, gone = (ids: string[]) => ids.length) {
  const purged: string[][] = [];
  t.mock.method(roomStore, "purgeRooms", async (_tx: unknown, ids: string[]) => (purged.push(ids), gone(ids)));
  return purged;
}

function live(t: TestContext, ids: string[]) {
  for (const roomId of ids) activeGames.set(roomId, onlineTable({ roomId }));
  t.after(() => ids.forEach((roomId) => activeGames.delete(roomId)));
}

test("stale rooms are purged page after page until a short one", async (t) => {
  const { asked } = answering(t, [{ rows: page("old", PAGE) }, { rows: page("older", 3) }, { rows: page("unasked", 1) }]);
  const purged = purging(t);
  assert.equal(await pruneStaleRooms(), PAGE + 3);
  assert.deepEqual([asked(), purged.map((ids) => ids.length)], [2, [PAGE, 3]]);
});

test("a room that came to life here after the page was read is not purged, and does not end the pass", async (t) => {
  const woken = page("woken", PAGE);
  const { asked } = answering(t, [{ rows: woken }, { rows: [...page("old", 2), woken[0]!] }]);
  live(t, woken.map((r) => r.id));
  const purged = purging(t);
  assert.equal(await pruneStaleRooms(), 2);
  assert.deepEqual(purged, [["old-0", "old-1"]]);
  assert.equal(asked(), 2);
});

test("a pass ends at a page with nothing to purge, and at one the store would not delete", async (t) => {
  const none = answering(t, [{ rows: [] }]);
  const purged = purging(t, () => 0);
  assert.equal(await pruneStaleRooms(), 0);
  assert.deepEqual([none.asked(), purged], [1, []]);

  const stuck = answering(t, Array(9).fill({ rows: page("stuck", PAGE) }));
  assert.equal(await pruneStaleRooms(), 0);
  assert.equal(stuck.asked(), 1, "the same rooms were asked for again");
});
