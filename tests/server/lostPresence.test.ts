// tests/server/lostPresence.test.ts — what a sweep's report of lost accounts writes, tells, and does to their seats.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lostPresenceHandler } from "../../server/socket/socketPresence.ts";
import { settleInFlight } from "../../server/shared/inFlight.ts";
import { clearRoomTimers, pending, seatKey } from "../../server/game/gameTimers.ts";
import type { TableActionDraft } from "../../server/game/tableActions.ts";
import type { Outcome } from "../../server/shared/refusal.ts";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";

function harness({ shown = false, stored = null as Date | null, answer = { ok: false, code: "NO_LIVE_GAME" } as Outcome } = {}) {
  const told: [string, string[], unknown][] = [];
  const checks: string[][] = [];
  const reads: string[][] = [];
  const writes: string[] = [];
  const routed: unknown[] = [];
  const { rt } = recordingRuntime();
  rt.route = async (action: TableActionDraft) => {
    routed.push(action);
    return answer;
  };
  const handle = lostPresenceHandler({
    rt,
    userStore: {
      updateLastSeen: async (userId, at) => void writes.push(`update ${userId} ${at?.toISOString()}`),
      settleLastSeen: async (userId, since, at) => {
        writes.push(`settle ${userId} ${since.toISOString()} ${at.toISOString()}`);
        return stored ?? at;
      },
    },
    friendStore: {
      friendIds: async (ids) => {
        reads.push([...ids]);
        return new Map(ids.map((id) => [id, ["bob"]]));
      },
    },
    tellStatus: (userId, friendIds, status) => void told.push([userId, [...friendIds], status]),
    shownOnlineAmong: async (ids) => {
      checks.push([...ids]);
      return new Set(shown ? ids : []);
    },
  });
  return { handle, told, writes, checks, reads, routed };
}

test("a departure with its leave time writes that time and tells the friends it", async () => {
  const { handle, told, writes } = harness();
  const leftAt = new Date("2026-01-01T10:00:00Z");
  handle(["alice"], leftAt, new Map(), new Map());
  await settleInFlight(5_000);
  assert.deepEqual(writes, [`update alice ${leftAt.toISOString()}`]);
  assert.deepEqual(told, [["alice", ["bob"], { online: false, lastSeen: leftAt.toISOString() }]]);
});

test("a departure with no leave time keeps a last_seen written since the connect, and tells the friends that", async () => {
  const kept = new Date("2026-01-01T09:30:00Z");
  const { handle, told, writes } = harness({ stored: kept });
  const since = new Date("2026-01-01T09:00:00Z");
  handle(["alice"], null, new Map([["alice", since]]), new Map());
  await settleInFlight(5_000);
  assert.equal(writes.length, 1);
  assert.match(writes[0]!, new RegExp(`^settle alice ${since.toISOString()} `), "a departure with no leave time overwrote last_seen outright");
  assert.deepEqual(told, [["alice", ["bob"], { online: false, lastSeen: kept.toISOString() }]]);
});

test("an account that reconnected elsewhere by the time its friends are read is not told to them as offline", async () => {
  const { handle, told } = harness({ shown: true });
  handle(["alice"], new Date(), new Map(), new Map());
  await settleInFlight(5_000);
  assert.deepEqual(told, []);
});

test("a sweep's batch reads presence and friends once, not once per account", async () => {
  const { handle, told, checks, reads } = harness();
  handle(["alice", "carol"], new Date(), new Map(), new Map());
  await settleInFlight(5_000);
  assert.deepEqual(checks, [["alice", "carol"]]);
  assert.deepEqual(reads, [["alice", "carol"]]);
  assert.equal(told.length, 2);
});

test("a swept account's seat is lost as a closed socket's is: the table is asked, and a waiting room holds it under the lobby grace", async (t) => {
  t.after(() => clearRoomTimers("lost-room"));
  const { handle, routed } = harness();
  const since = new Date("2026-01-01T09:00:00Z");
  handle(["alice", "carol"], null, new Map([["alice", since], ["carol", since]]), new Map([["alice", "lost-room"]]));
  await settleInFlight(5_000);
  assert.deepEqual(routed, [{ kind: "seatLost", roomId: "lost-room", userId: "alice", connectedAt: since.getTime() }]);
  assert.equal(pending("lobbyGrace", seatKey("lost-room", "alice")), true, "the waiting room's seat was not held under the lobby grace");
});

test("a swept account's seat at a live table is left to the table's own answer, with no lobby grace", async (t) => {
  t.after(() => clearRoomTimers("live-room"));
  const { handle, routed } = harness({ answer: { ok: true } });
  handle(["alice"], null, new Map(), new Map([["alice", "live-room"]]));
  await settleInFlight(5_000);
  assert.equal(routed.length, 1);
  assert.equal(pending("lobbyGrace", seatKey("live-room", "alice")), false);
});
