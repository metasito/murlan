import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { createLogger } from "../../server/shared/logger.ts";
import { createRequestLogger } from "../../server/http/logger.ts";
import { routineRequest } from "../../scripts/dev/routineRequest.mjs";

test("a browser run's server output loses the answered requests and keeps everything else", async () => {
  const lines: string[] = [];
  const log = createLogger(new Writable({ write: (chunk, _, done) => (lines.push(String(chunk).trimEnd()), done()) }));
  const requests = createRequestLogger(log);
  const server = createServer((req, res) => {
    requests(req, res);
    // As Express leaves a matched request: an unrouted success is never logged.
    Object.assign(req, { route: { path: "/:status" } });
    res.statusCode = Number(req.url!.slice(1));
    res.end();
  }).listen(0, "127.0.0.1");
  try {
    await new Promise((up) => server.once("listening", up));
    for (const status of [200, 304, 404, 500]) await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/${status}`);
  } finally {
    server.closeAllConnections();
    await new Promise((down) => server.close(down));
  }
  log.warn("Play refused");
  const kept = lines.filter((line) => !routineRequest(line)).map((line) => JSON.parse(line));
  assert.equal(lines.length, 5);
  assert.deepEqual(kept.map((l) => l.res?.statusCode ?? l.msg), [404, 500, "Play refused"]);
  assert.equal(routineRequest('{"msg":"request completed"'), false);
});
