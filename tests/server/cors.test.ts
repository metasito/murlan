// tests/server/cors.test.ts — the allowlist trusted any http://localhost:* origin
// with credentials, in production too, so anything a user ran locally could
// drive their live session. The dev loop needs it; production must not have it.
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import { __testables } from "../../server/app.ts";
import { isAllowedOrigin, trustProxySetting } from "../../server/http/cors.ts";

// @types/node declares NODE_ENV readonly, so it needs the index signature.
function setNodeEnv(value: string | undefined): void {
  const env = process.env as Record<string, string | undefined>;
  if (value === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = value;
}

const saved = {
  NODE_ENV: process.env.NODE_ENV,
  PUBLIC_HOST: process.env.PUBLIC_HOST,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
};

function restore(): void {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe("isAllowedOrigin", () => {
  beforeEach(() => {
    process.env.PUBLIC_HOST = "murlan.example.app";
    delete process.env.ALLOWED_ORIGINS;
  });

  afterEach(restore);

  test("localhost is allowed in development", () => {
    setNodeEnv("development");
    assert.equal(isAllowedOrigin("http://localhost:8081"), true);
    assert.equal(isAllowedOrigin("http://127.0.0.1:5000"), true);
  });

  test("localhost is refused in production", () => {
    setNodeEnv("production");
    assert.equal(isAllowedOrigin("http://localhost:8081"), false);
    assert.equal(isAllowedOrigin("http://127.0.0.1:5000"), false);
  });

  test("the real deployment origin is allowed in production", () => {
    setNodeEnv("production");
    assert.equal(isAllowedOrigin("https://murlan.example.app"), true);
  });

  test("ALLOWED_ORIGINS adds full origins beside PUBLIC_HOST", () => {
    setNodeEnv("production");
    process.env.ALLOWED_ORIGINS = "https://a.example.com, http://b.example.com:8080";
    assert.equal(isAllowedOrigin("https://a.example.com"), true);
    assert.equal(isAllowedOrigin("http://b.example.com:8080"), true);
    assert.equal(isAllowedOrigin("https://murlan.example.app"), true);
  });

  test("an unrelated origin is refused either way", () => {
    for (const env of ["development", "production"]) {
      setNodeEnv(env);
      assert.equal(isAllowedOrigin("https://evil.example.com"), false);
    }
  });

  test("a missing Origin header stays allowed — native clients send none", () => {
    setNodeEnv("production");
    assert.equal(isAllowedOrigin(undefined), true);
    assert.equal(isAllowedOrigin(null), true);
  });
});

describe("a write that names its origin", () => {
  afterEach(restore);

  test("is answered from the app's own pages and from no other, and a read or a native client always", async (t) => {
    setNodeEnv("production");
    process.env.PUBLIC_HOST = "murlan.example.app";
    delete process.env.ALLOWED_ORIGINS;
    const app = express();
    __testables.setupCors(app);
    app.all("*path", (_req, res) => void res.sendStatus(204));
    const server = app.listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const own = "https://murlan.example.app";
    const other = "https://other.example.com";
    for (const [method, path, origin, status] of [
      ["POST", "/api/x", own, 204],
      ["POST", "/api/x", undefined, 204],
      ["GET", "/api/x", other, 204],
      ["OPTIONS", "/api/x", other, 200],
      ["POST", "/api/x", other, 403],
      ["DELETE", "/api/x", other, 403],
      ["POST", "/admin/x", own, 204],
      ["POST", "/admin/x", other, 403],
      ["POST", "/admin/x", "null", 403],
    ] as const) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: origin ? { origin } : {} });
      assert.equal(res.status, status, `${method} ${path} from ${origin}`);
    }

    // A phone on the computer's own address: played locally, never a reason to trust it live.
    for (const [env, status] of [["production", 403], ["development", 204]] as const) {
      setNodeEnv(env);
      const lan = "192.168.1.20:5000";
      const req = http.request({ port, host: "127.0.0.1", method: "POST", path: "/api/x", headers: { host: lan, origin: `http://${lan}` } }).end();
      const [res] = await once(req, "response") as [http.IncomingMessage];
      res.resume();
      assert.equal(res.statusCode, status, `the page's own address in ${env}`);
    }
  });
});

describe("trustProxySetting", () => {
  afterEach(restore);

  test("trusts the manifest's proxy hops in production", () => {
    const { proxyHops } = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, "..", "..", "deploy", "runtime.json"), "utf8")
    );
    setNodeEnv("production");
    assert.equal(trustProxySetting(), proxyHops);
  });

  test("sees the player's address through Cloudflare's tunnel and Traefik, not a forged one", async () => {
    setNodeEnv("production");
    const app = express();
    app.set("trust proxy", trustProxySetting());
    app.get("/", (req, res) => void res.send(req.ip));
    const server = app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const { port } = server.address() as AddressInfo;
      // As it arrives: what the client forged, the client Cloudflare saw, cloudflared as Traefik saw it.
      const res = await fetch(`http://127.0.0.1:${port}/`, {
        headers: { "x-forwarded-for": "203.0.113.66, 198.51.100.7, 172.18.0.1" },
      });
      assert.equal(await res.text(), "198.51.100.7");
    } finally {
      server.close();
    }
  });

  test("trusts no proxy in development", () => {
    setNodeEnv("development");
    assert.equal(trustProxySetting(), false);
  });
});
