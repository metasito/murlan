import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from "node:zlib";
import compression from "compression";
import express from "express";
import { __testables } from "../../server/app.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const HASH = "0123456789abcdef0123456789abcdef";
const body = Buffer.from("console.log('murlan');".repeat(200));
const JS = `/_expo/static/js/web/entry-${HASH}.js`;
const NO_BR = `/_expo/static/js/web/other-${HASH}.js`;
let root = "";
let server: http.Server;
let port = 0;

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), "murlan-precompressed-"));
  const dir = path.join(root, "dist", "_expo", "static", "js", "web");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(root, "dist", "index.html"), "<!doctype html><title>shell</title>");
  writeFileSync(path.join(dir, `entry-${HASH}.js`), body);
  writeFileSync(path.join(dir, `entry-${HASH}.js.br`), brotliCompressSync(body));
  writeFileSync(path.join(dir, `entry-${HASH}.js.gz`), gzipSync(body));
  writeFileSync(path.join(dir, `other-${HASH}.js`), body);
  writeFileSync(path.join(dir, `other-${HASH}.js.gz`), gzipSync(body));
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

function request(pathname: string, headers: Record<string, string>, method = "GET"): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    http
      .request({ port, path: pathname, method, agent: false, headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      })
      .on("error", reject)
      .end();
  });
}

const get = (p: string, accept?: string) => request(p, accept === undefined ? {} : { "accept-encoding": accept });

test("br is served from the precompressed file when accepted, with the original type and the year-long cache", async () => {
  const res = await get(JS, "gzip, deflate, br");
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-encoding"], "br");
  assert.match(String(res.headers["content-type"]), /javascript/);
  assert.equal(res.headers["cache-control"], "public, max-age=31536000, immutable");
  assert.match(String(res.headers.vary), /Accept-Encoding/);
  assert.deepEqual(res.body, brotliCompressSync(body));
  assert.deepEqual(brotliDecompressSync(res.body), body);
});

test("gzip is served when it is the only one accepted", async () => {
  const res = await get(JS, "gzip");
  assert.equal(res.headers["content-encoding"], "gzip");
  assert.match(String(res.headers["content-type"]), /javascript/);
  assert.equal(res.headers["cache-control"], "public, max-age=31536000, immutable");
  assert.match(String(res.headers.vary), /Accept-Encoding/);
  assert.deepEqual(gunzipSync(res.body), body);
});

test("no Accept-Encoding gets the identity file, still with Vary", async () => {
  const res = await get(JS);
  assert.equal(res.headers["content-encoding"], undefined);
  assert.match(String(res.headers.vary), /Accept-Encoding/);
  assert.deepEqual(res.body, body);
});

test("a missing .br falls back to the .gz, and a refused br (q=0) is not served", async () => {
  assert.equal((await get(NO_BR, "br, gzip")).headers["content-encoding"], "gzip");
  assert.equal((await get(JS, "br;q=0, gzip")).headers["content-encoding"], "gzip");
});

test("a hashed file with no precompressed sibling is still served whole", async () => {
  const res = await get(NO_BR, "identity");
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-encoding"], undefined);
  assert.deepEqual(res.body, body);
});

test("index.html is not precompressed", async () => {
  const res = await get("/index.html", "br");
  assert.equal(res.headers["content-encoding"], undefined);
  assert.equal(res.headers["cache-control"], "no-cache");
});

test("HEAD answers with the encoding headers and no body", async () => {
  const res = await request(JS, { "accept-encoding": "br" }, "HEAD");
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-encoding"], "br");
  assert.equal(Number(res.headers["content-length"]), brotliCompressSync(body).length);
  assert.equal(res.body.length, 0);
});

test("a Range request is answered from the encoded bytes", async () => {
  const res = await request(JS, { "accept-encoding": "br", range: "bytes=0-9" });
  assert.equal(res.status, 206);
  assert.equal(res.headers["content-encoding"], "br");
  assert.deepEqual(res.body, brotliCompressSync(body).subarray(0, 10));
});

test("a traversal does not reach outside dist", async () => {
  const res = await get(`/_expo/..%2f..%2fpackage-${HASH}.json`, "br");
  assert.notEqual(res.headers["content-encoding"], "br");
});
