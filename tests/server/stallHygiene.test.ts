// Outbound calls and writes that must not hold a request, a deal or the pool hostage.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { recordingRuntime } from "../helpers/recordingRuntime.ts";
import { sendMail } from "../../server/http/mail.ts";
import { logger } from "../../server/shared/logger.ts";
import { OUTBOUND_TIMEOUT_MS } from "../../server/http/outbound.ts";
import { notifyUser } from "../../server/socket/push.ts";
import { dealRound } from "../../server/game/dealRound.ts";
import { roomStore } from "../../server/store/roomStore.ts";
import { db, openDatabase } from "../../server/store/db.ts";
import { activeGames } from "../../server/game/gameRoom.ts";
import { onlineTable } from "../helpers/onlineTable.ts";
import { clearRoomTimers } from "../../server/game/gameTimers.ts";
import { seat, state } from "../support/game.ts";

openDatabase();

/** A fetch that never answers on its own, and an `AbortSignal.timeout` the test fires. */
function neverAnswering(t: TestContext) {
  const timeouts: number[] = [];
  const controller = new AbortController();
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    timeouts.push(ms);
    return controller.signal;
  });
  t.mock.method(globalThis, "fetch", (_url: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")));
    })
  );
  return { timeouts, expire: () => controller.abort() };
}

function quietDb(t: TestContext) {
  t.mock.method(db(), "insert", () => ({ values: async () => {} }));
}

function mailConfigured(t: TestContext) {
  quietDb(t);
  const saved = { key: process.env.RESEND_API_KEY, from: process.env.MAIL_FROM_ADDRESS };
  process.env.RESEND_API_KEY = "re_test";
  process.env.MAIL_FROM_ADDRESS = "noreply@example.test";
  t.after(() => {
    for (const [k, v] of [["RESEND_API_KEY", saved.key], ["MAIL_FROM_ADDRESS", saved.from]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

test("only an address the mail provider refuses is the player's doing, and every other refusal is a server error with its name", async (t) => {
  mailConfigured(t);
  const errors = t.mock.method(logger, "error", () => {});
  const warnings = t.mock.method(logger, "warn", () => {});
  const refusals: [number, string, "warn" | "error", RegExp][] = [
    [422, '{"name":"validation_error","message":"Invalid `to`: a@example.test"}', "warn", /validation_error/],
    [422, '{"name":"validation_error","message":"Invalid `from` field. a@example.test"}', "error", /validation_error/],
    [422, '{"name":"validation_error"}', "error", /validation_error/],
    [422, '{"name":"invalid_from_address"}', "error", /invalid_from_address/],
    [403, '{"name":"validation_error"}', "error", /validation_error/],
    [502, "<html>a@example.test</html>", "error", /unnamed/],
  ];
  for (const [status, body, level, said] of refusals) {
    errors.mock.resetCalls();
    warnings.mock.resetCalls();
    t.mock.method(globalThis, "fetch", async () => new Response(body, { status }));
    assert.equal(await sendMail("a@example.test", "s", "t", "user-1"), false);
    assert.deepEqual([warnings.mock.callCount(), errors.mock.callCount()], level === "warn" ? [1, 0] : [0, 1], `${status} ${body}`);
    const line = JSON.stringify([...warnings.mock.calls, ...errors.mock.calls].map((c) => c.arguments));
    assert.match(line, said);
    assert.doesNotMatch(line, /example\.test/, "the address reached the log");
  }
});

test("a mail provider that never answers resolves false", async (t) => {
  mailConfigured(t);
  const fetchHangs = neverAnswering(t);
  const sent = sendMail("a@example.test", "s", "t", "user-1");
  fetchHangs.expire();
  assert.equal(await sent, false);
  assert.deepEqual(fetchHangs.timeouts, [OUTBOUND_TIMEOUT_MS]);
});

test("a push service that never answers lets notifyUser return", async (t) => {
  t.mock.method(db(), "select", () => ({
    from: () => ({ where: async () => [{ token: "ExponentPushToken[a]", locale: "en" }] }),
  }));
  const fetchHangs = neverAnswering(t);
  const done = notifyUser("user-1", { title: "Murlan", code: "FRIEND_INVITE", params: { username: "Ana" } });
  await new Promise((r) => setImmediate(r));
  fetchHangs.expire();
  await done;
  assert.deepEqual(fetchHangs.timeouts, [OUTBOUND_TIMEOUT_MS]);
});

test("a hanging status write still deals the round", async (t) => {
  const { rt, sent } = recordingRuntime({ writers: { updateRoomStatus: () => new Promise(() => {}) } });
  const game = onlineTable({ roomId: "deal-hangs", maxPlayers: 2 });
  activeGames.set("deal-hangs", game);
  t.after(() => {
    clearRoomTimers("deal-hangs");
    activeGames.delete("deal-hangs");
  });

  const settled = await Promise.race([
    dealRound(rt, game, state({ players: [seat(0), seat(1)] })).then(() => "dealt"),
    new Promise((r) => setTimeout(() => r("stalled"), 200)),
  ]);
  assert.equal(settled, "dealt");
  const emitted = sent.map((e) => e.event);
  assert.ok(emitted.includes("game:started"), `emitted: ${emitted.join(", ")}`);
});

test("a room's status writes land in the order they were issued", async (t) => {
  const started: string[] = [];
  const landed: string[] = [];
  const release = new Map<string, () => void>();
  t.mock.method(db(), "update", () => ({
    set: ({ status }: { status: string }) => ({
      where: () => {
        started.push(status);
        return new Promise<void>((resolve) =>
          release.set(status, () => {
            landed.push(status);
            resolve();
          })
        );
      },
    }),
  }));

  const dealt = roomStore.updateRoomStatus("ordered-room", "in_progress");
  const closed = roomStore.updateRoomStatus("ordered-room", "finished");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, ["in_progress"], "the later write ran beside the earlier one");

  release.get("in_progress")!();
  await dealt;
  await new Promise((r) => setImmediate(r));
  release.get("finished")!();
  await closed;
  assert.deepEqual(landed, ["in_progress", "finished"]);
});
