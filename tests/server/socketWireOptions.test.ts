// The socket wire bounds: deflate stays off until measured a candidate
// (docs/BACKEND-HARNESS.md § perMessageDeflate), and the inbound cap is
// sized to the largest legitimate intent, not Socket.IO's 100 KB default.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SOCKET_WIRE_OPTIONS } from "../../server/socket/socket.ts";

test("per-message deflate is explicitly off and the inbound cap is 16 KiB", () => {
  assert.equal(SOCKET_WIRE_OPTIONS.perMessageDeflate, false);
  assert.equal(SOCKET_WIRE_OPTIONS.maxHttpBufferSize, 16_384);
});
