import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { scriptLock } from "../helpers/scriptedLock.ts";
import { applyOrForward } from "../../server/game/tableRouter.ts";
import { closeOwnership, ownershipKey, reopenOwnership } from "../../server/game/gameOwnership.ts";
import { activeGameStore } from "../../server/store/activeGameStore.ts";
import { activeGames, __resetShutdown, beginShutdown } from "../../server/game/gameRoom.ts";
import type { TableActionDraft } from "../../server/game/tableActions.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { ownedElsewhere, recordingRuntime } from "../helpers/recordingRuntime.ts";

const ROOM = "table-router-shutdown-room";

beforeEach(() => reopenOwnership({ onRoomLost: () => {}, rows: activeGameStore }));
afterEach(async () => {
  activeGames.delete(ROOM);
  __resetShutdown();
  await closeOwnership();
});

const HELD_ELSEWHERE = { elsewhere: [ownershipKey(ROOM)] };
const reaction = { kind: "reaction", roomId: ROOM, userId: "ana", emoji: "👍" } as TableActionDraft;
const startMatch = { kind: "startMatch", roomId: ROOM, userId: "ana", fillWithBots: true } as TableActionDraft;

const disowned = { ok: false, code: "NOT_THIS_INSTANCE" } as const;

describe("a process on its way out", () => {
  test("still asks the instance that holds a table, and returns its answer", async (t) => {
    scriptLock(t, HELD_ELSEWHERE);
    const { rt } = recordingRuntime({ peers: ownedElsewhere(() => ({ ok: false, code: "NOT_SEATED" })).peers });
    beginShutdown();
    assert.deepEqual(await applyOrForward(rt, reaction), { ok: false, code: "NOT_SEATED" });
  });

  test("finds no game when the owner disowns the table and its lock is free, and deals none for a start", async (t) => {
    const lock = scriptLock(t);
    const { rt } = recordingRuntime({ peers: ownedElsewhere(() => disowned).peers });
    beginShutdown();
    assert.deepEqual(await applyOrForward(rt, reaction), { ok: false, code: "NO_LIVE_GAME" });
    assert.deepEqual(await applyOrForward(rt, startMatch), { ok: false, code: "NO_LIVE_GAME" });
    assert.equal(activeGames.has(ROOM), false);
    assert.equal(lock.asked, 0);
  });

  test("does not read an owner that failed to answer as nobody holding the table", async (t) => {
    scriptLock(t, HELD_ELSEWHERE);
    const { rt } = recordingRuntime({ peers: ownedElsewhere(() => "silent").peers });
    beginShutdown();
    assert.deepEqual(await applyOrForward(rt, reaction), { ok: false, code: "TABLE_UNREACHABLE" });
    assert.deepEqual(await applyOrForward(rt, startMatch), { ok: false, code: "TABLE_UNREACHABLE" });
  });

  test("does not read a free lock as no game while the owner is up but silent, or its inbox could not be reached", async (t) => {
    scriptLock(t);
    const silent = ownedElsewhere(() => "silent").peers;
    const unreachable = { ...silent, send: async () => Promise.reject(new Error("inbox gone")) };
    beginShutdown();
    for (const peers of [silent, unreachable]) {
      assert.deepEqual(await applyOrForward(recordingRuntime({ peers }).rt, reaction), { ok: false, code: "TABLE_UNREACHABLE" });
    }
  });

  for (const [lock, held] of [["held elsewhere", HELD_ELSEWHERE], ["unreadable", { unreadable: true }]] as const) {
    test(`does not read a missing owner record as nobody holding the table while its lock is ${lock}`, async (t) => {
      scriptLock(t, held);
      const { rt } = recordingRuntime();
      beginShutdown();
      assert.deepEqual(await applyOrForward(rt, reaction), { ok: false, code: "TABLE_UNREACHABLE" });
    });
  }

  test("still applies an action to a table it holds, without asking anyone", async () => {
    const { peers, asks } = ownedElsewhere(() => ({ ok: true }));
    const { rt, sent } = recordingRuntime({ peers });
    activeGames.set(
      ROOM,
      onlineTable({ roomId: ROOM, playerMap: { 0: "ana" }, gameState: { players: [{ name: "Ana" }] } as never })
    );
    beginShutdown();
    assert.deepEqual(await applyOrForward(rt, reaction), { ok: true });
    assert.deepEqual(asks, []);
    assert.equal(sent.filter((e) => e.event === "game:reaction").length, 1);
  });
});
