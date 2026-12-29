import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { __testables } from "../../server/app.ts";
import { HTTP } from "../../shared/http.ts";
import { served } from "../helpers/served.ts";

test("only the API varies by origin, so a shared cache keeps one copy of a static file", async (t) => {
  const app = express();
  __testables.setupCors(app);
  app.use((_req, res) => void res.send("ok"));
  const { request, close } = await served(app);
  t.after(close);
  const headers = { origin: "http://localhost:8081" };
  const file = await request("/word.webp", { headers });
  assert.equal(file.headers.vary, undefined);
  assert.equal(file.headers["access-control-allow-origin"], undefined);
  const api = await request("/api/auth/me", { headers });
  assert.equal(api.headers.vary, "Origin");
  assert.equal(api.headers["access-control-allow-origin"], headers.origin);
});

test("a browser's preflight is allowed every method the player API mounts", async (t) => {
  const app = express();
  __testables.setupCors(app);
  const { request, close } = await served(app);
  t.after(close);
  const used = [...new Set(Object.keys(HTTP).map((key) => key.split(" ")[0]!))];
  assert.ok(used.includes("PATCH") && used.includes("DELETE"), `the contract no longer uses PATCH and DELETE: ${used.join(", ")}`);
  for (const method of used) {
    const headers = { origin: "http://localhost:8081", "access-control-request-method": method };
    const res = await request("/api/users/me", { method: "OPTIONS", headers });
    assert.equal(res.status, 200);
    const allowed = String(res.headers["access-control-allow-methods"] ?? "").split(/\s*,\s*/);
    assert.ok(allowed.includes(method), `${method} is used by the contract but the preflight allows only ${allowed.join(", ")}`);
  }
});
