import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { __testables } from "../../server/app.ts";
import { HTTP } from "../../shared/http.ts";

let server: http.Server;
let port = 0;

before(async () => {
  const app = express();
  __testables.setupCors(app);
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

/** `agent: false`, as in `tests/server/logRedaction.test.ts`: a pooled socket aborts `--test-force-exit`. */
function preflight(method: string) {
  return new Promise<{ status: number; allowed: string[] }>((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: "/api/users/me",
        method: "OPTIONS",
        headers: { origin: "http://localhost:8081", "access-control-request-method": method },
        agent: false,
      },
      (res) => {
        res.resume();
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            allowed: String(res.headers["access-control-allow-methods"] ?? "")
              .split(",")
              .map((m) => m.trim())
              .filter(Boolean),
          })
        );
      }
    );
    req.on("error", reject);
    req.end();
  });
}

test("a browser's preflight is allowed every method the player API mounts", async () => {
  const used = [...new Set(Object.keys(HTTP).map((key) => key.split(" ")[0]!))];
  assert.ok(used.includes("PATCH") && used.includes("DELETE"), `the contract no longer uses PATCH and DELETE: ${used.join(", ")}`);
  for (const method of used) {
    const res = await preflight(method);
    assert.equal(res.status, 200);
    assert.ok(res.allowed.includes(method), `${method} is used by the contract but the preflight allows only ${res.allowed.join(", ")}`);
  }
});
