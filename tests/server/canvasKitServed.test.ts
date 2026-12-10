import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { gunzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import compression from "compression";
import express from "express";
import { __testables } from "../../server/app.ts";
import { CANVASKIT_URL } from "../../lib/canvaskit.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const installed = createRequire(import.meta.url).resolve("canvaskit-wasm/bin/full/canvaskit.wasm");
let root = "";
let server: http.Server;
let port = 0;

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), "murlan-canvaskit-"));
  mkdirSync(path.join(root, "dist"));
  writeFileSync(path.join(root, "dist", "index.html"), "<!doctype html><title>the SPA shell</title>");
  process.chdir(root);
  const app = express();
  app.use(compression());
  __testables.configureWebBuild(app);
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  port = (server.address() as AddressInfo).port;
  process.chdir(repoRoot);
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(root, { recursive: true, force: true });
});

function get(pathname: string): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    http
      .get({ port, path: pathname, agent: false, headers: { "accept-encoding": "gzip" } }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      })
      .on("error", reject);
  });
}

test("the app's own origin serves the installed CanvasKit wasm, gzipped, for a year", async () => {
  const res = await get(`${CANVASKIT_URL}canvaskit.wasm`);
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "application/wasm");
  assert.equal(res.headers["cache-control"], "public, max-age=31536000, immutable");
  assert.equal(res.headers["content-encoding"], "gzip");
  assert.deepEqual(gunzipSync(res.body), readFileSync(installed));
});
