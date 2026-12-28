// The socket wire bounds: deflate stays off, having failed its load run
// (docs/BACKEND-HARNESS.md § perMessageDeflate), and the inbound cap is
// sized to the largest legitimate intent, not Socket.IO's 100 KB default.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SOCKET_WIRE_OPTIONS } from "../../server/socket/socket.ts";
import { afkTimeoutMs } from "../../server/game/gameTimers.ts";

test("per-message deflate is explicitly off and the inbound cap is 16 KiB", () => {
  assert.equal(SOCKET_WIRE_OPTIONS.perMessageDeflate, false);
  assert.equal(SOCKET_WIRE_OPTIONS.maxHttpBufferSize, 16_384);
});

test("a link that dies as a turn begins is noticed before the turn is played for its player", () => {
  const noticedWithin = SOCKET_WIRE_OPTIONS.pingInterval + SOCKET_WIRE_OPTIONS.pingTimeout;
  assert.ok(noticedWithin < afkTimeoutMs(), `a dead link goes unnoticed for ${noticedWithin} ms of a ${afkTimeoutMs()} ms turn`);
});

test("a phone that stalls for twelve seconds keeps its link", () => {
  assert.ok(SOCKET_WIRE_OPTIONS.pingTimeout > 12_000, `a link is given up after ${SOCKET_WIRE_OPTIONS.pingTimeout} ms without an answer`);
});
