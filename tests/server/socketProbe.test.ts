// `socket:probe` is how a client back from the background tells a live connection from a dead one,
// so its answer must not wait on anything a live server can be slow at.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { GameSocket } from "../../server/socket/socketTypes.ts";
import { __resetRateLimits } from "../../server/socket/socketSafety.ts";
import { answerProbes } from "../../server/socket/socketPresence.ts";

function fakeSocket(intentQueue: Promise<unknown>) {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  const socket = {
    id: "s1",
    data: { userId: "u1", intentQueue },
    on: (event: string, cb: (...args: unknown[]) => void) => handlers.set(event, cb),
    emit: () => {},
  };
  const send = (event: string, body?: unknown) =>
    new Promise<unknown>((resolve) => handlers.get(event)!(body, resolve));
  return { socket: socket as unknown as GameSocket, send };
}

/** `answer`, if it settles in the same turn of the event loop; a probe has nothing to wait for. */
const atOnce = <T>(answer: Promise<T>) =>
  Promise.race([answer, new Promise<"unanswered">((resolve) => setImmediate(() => resolve("unanswered")))]);

beforeEach(() => __resetRateLimits());

test("a probe is answered while an intent of the same socket is still running", async () => {
  const running = new Promise(() => {});
  const { socket, send } = fakeSocket(running);
  answerProbes(socket);

  assert.deepEqual(await atOnce(send("socket:probe", {})), { ok: true });
  assert.equal(socket.data.intentQueue, running, "the next intent still waits on the running one, not on the probe");
});
