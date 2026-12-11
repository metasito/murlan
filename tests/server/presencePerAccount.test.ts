// One account on a peer not confirmed up leaves only what depends on it unanswered: the
// finished-table sweep and the orphan wake still act on every table that does not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { sweepFinishedTables } from "../../server/game/gamePersistence.ts";
import { resumeOrphanedTables } from "../../server/game/tableLifecycle.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { startRound } from "../../lib/game/gameEngine.ts";

const SEATS = ["Ana", "Besi"].map((name, i) => ({ name, type: "human" as const, id: `player_${i}` }));

function finishedTable(roomId: string, players: string[]) {
  activeGames.set(
    roomId,
    onlineTable({
      roomId,
      playerMap: Object.fromEntries(players.map((p, i) => [i, p])),
      matchOver: true,
      gameState: { ...startRound(SEATS, "free_for_all"), roundOver: true },
    })
  );
}

test("a sweep disposes a finished table whose players are all gone, though another table's player is on a peer not confirmed up", async (t) => {
  const { rt, cluster } = recordingRuntime();
  const [gone, held] = ["per-account-gone", "per-account-held"];
  t.after(() => [gone, held].forEach((room) => activeGames.delete(room)));
  finishedTable(gone, ["ana", "besi"]);
  finishedTable(held, ["cami", "dren"]);
  cluster.online = new Set(["cami"]);
  cluster.unconfirmed = new Set(["cami"]);

  await sweepFinishedTables(rt);

  assert.equal(activeGames.has(held), true, "a table was disposed under a player who may still be connected");
  assert.equal(activeGames.has(gone), false, "an unrelated peer held back a table nobody is at");
});

test("a wake resumes an asleep table with a connected player, though another's player is on a peer not confirmed up, and says that one may be stranded", async (t) => {
  const { rt, cluster } = recordingRuntime();
  cluster.online = new Set(["ana", "eli"]);
  cluster.unconfirmed = new Set(["eli"]);
  t.mock.method(rt.store.games, "listResumable", async () => [
    { roomId: "per-account-asleep", userIds: ["ana", "besi"], matchOver: false, pending: false },
    { roomId: "per-account-unknown", userIds: ["eli"], matchOver: false, pending: false },
    { roomId: "per-account-nobody", userIds: ["fan"], matchOver: false, pending: false },
  ]);
  const routed = t.mock.method(rt, "route", async () => ({ ok: true }));

  const settled = await resumeOrphanedTables(rt);

  assert.deepEqual(
    routed.mock.calls.map((c) => c.arguments[0]),
    [{ kind: "resume", roomId: "per-account-asleep", userId: "ana" }],
    "the wake resumed nothing, or resumed on a player not confirmed connected"
  );
  assert.equal(settled, false, "a table whose only player may be connected was called settled");
});
