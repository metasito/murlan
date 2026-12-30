// A socket's intents wait behind its earlier ones, so whatever is refused must be refused before it
// waits: a queued packet holds its payload for as long as the handler ahead of it is held.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { RoomLeaveSchema } from "../../shared/socketSchemas.ts";
import { __resetRateLimits, MAX_QUEUED_INTENTS, onEvent } from "../../server/socket/socketSafety.ts";

beforeEach(() => __resetRateLimits());

function heldSocket(limit = 1_000) {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const socket = {
    data: { userId: "flooder" } as Record<string, unknown>,
    disconnected: 0,
    on: (event: string, listener: (...args: unknown[]) => void) => listeners.set(event, listener),
    emit: () => true,
    disconnect(close?: boolean) {
      if (close) this.disconnected += 1;
    },
  };
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  let ran = 0;
  onEvent(socket as never, "room:leave", RoomLeaveSchema, async () => {
    ran += 1;
    await held;
    return { ok: true };
  }, { limit, windowMs: 10_000 });
  const replies: { ok: boolean; code?: string }[] = [];
  const send = () => listeners.get("room:leave")!({}, (reply: { ok: boolean; code?: string }) => replies.push(reply));
  return { socket, send, replies, release, ran: () => ran };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a packet over its limit is refused while the queue is held, not after it", async () => {
  const { socket, send, replies, release } = heldSocket(2);
  for (let i = 0; i < 5; i++) send();
  await settle();
  assert.deepEqual(replies, Array(3).fill({ ok: false, code: "RATE_LIMITED" }));
  assert.equal(socket.disconnected, 0, "a client over one limit was cut off");
  release();
  await settle();
  assert.equal(replies.filter((r) => r.ok).length, 2);
});

test("a queue at its cap takes nothing more and drops the connection", async () => {
  assert.ok(MAX_QUEUED_INTENTS <= 100, "a cap this deep holds megabytes per socket");
  const { socket, send, replies, release, ran } = heldSocket();
  for (let i = 0; i < MAX_QUEUED_INTENTS; i++) send();
  await settle();
  assert.deepEqual([replies.length, socket.disconnected], [0, 0]);
  send();
  await settle();
  assert.deepEqual([replies, socket.disconnected], [[{ ok: false, code: "RATE_LIMITED" }], 1]);
  release();
  await settle();
  assert.equal(ran(), MAX_QUEUED_INTENTS, "an intent queued before the cap was lost");
});

test("a drained queue gives its room back", async () => {
  const { socket, send, replies, release } = heldSocket();
  release();
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < MAX_QUEUED_INTENTS; i++) send();
    await settle();
  }
  assert.equal(replies.filter((r) => r.ok).length, 3 * MAX_QUEUED_INTENTS);
  assert.equal(socket.disconnected, 0);
});
