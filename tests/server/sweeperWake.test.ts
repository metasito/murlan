// A file of its own: a process has one sweeper. The wake a gone instance sets off resumes what
// it stranded and nothing else, and does not give up on a pass that left a table stranded.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SQL } from "drizzle-orm";
import { db, openDatabase } from "../../server/store/db.ts";
import { startSweeper, wakeOrphans, WAKE_RETRY_MS } from "../../server/game/gamePersistence.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { startRound } from "../../lib/game/gameEngine.ts";

openDatabase();

async function settle() {
  for (let i = 0; i < 200; i++) await new Promise((resolve) => setImmediate(resolve));
}

const passes: boolean[] = [];
let settles = (_pass: number) => true;
const { rt } = recordingRuntime();
startSweeper(rt, async () => {
  const settled = settles(passes.length);
  passes.push(settled);
  return settled;
});

test("a wake leaves a table between rounds to its vote deadline, though its players read offline", async (t) => {
  t.mock.method(db(), "execute", async (_q: SQL) => ({ rows: [], rowCount: 0 }));
  const room = "sweeper-wake-between-rounds";
  const seats = ["Ana", "Besi"].map((name, i) => ({ name, type: "human" as const, id: `player_${i}` }));
  activeGames.set(room, onlineTable({ roomId: room, playerMap: { 0: "ana", 1: "besi" }, gameState: { ...startRound(seats, "free_for_all"), roundOver: true } }));
  t.after(() => activeGames.delete(room));
  passes.length = 0;

  wakeOrphans();
  await settle();

  assert.equal(passes.length, 1, "the wake did not resume orphans");
  assert.equal(activeGames.has(room), true, "the wake disposed a table between rounds whose players had just been swept offline");
});

test("a wake whose pass leaves a table stranded passes again on its backoff, until one settles", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(db(), "execute", async (_q: SQL) => ({ rows: [], rowCount: 0 }));
  passes.length = 0;
  settles = (pass) => pass >= 2;

  wakeOrphans();
  await settle();
  for (const delay of WAKE_RETRY_MS.slice(0, 2)) {
    t.mock.timers.tick(delay);
    await settle();
  }
  assert.deepEqual(passes, [false, false, true]);
  t.mock.timers.tick(WAKE_RETRY_MS.reduce((a, b) => a + b));
  await settle();
  assert.equal(passes.length, 3, "a wake passed again after one settled");
});

test("a wake that never settles stops after its last backoff, leaving the table to the periodic pass", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(db(), "execute", async (_q: SQL) => ({ rows: [], rowCount: 0 }));
  passes.length = 0;
  settles = () => false;

  wakeOrphans();
  await settle();
  for (const delay of [...WAKE_RETRY_MS, ...WAKE_RETRY_MS]) {
    t.mock.timers.tick(delay);
    await settle();
  }
  assert.equal(passes.length, 1 + WAKE_RETRY_MS.length);
});
