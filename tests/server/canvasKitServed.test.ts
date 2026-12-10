import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import compression from "compression";
import express from "express";
import { __testables } from "../../server/app.ts";
import { canvasKitDir } from "../../server/http/canvasKit.ts";
import { CANVASKIT_URL, CANVASKIT_VERSION } from "../../lib/canvaskit.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
// Skia's own resolution: the copy Metro bundles skia's CanvasKit loader from, which is not always the one hoisted to the root.
const skiaPackage = createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json");
const skiaWasm = createRequire(skiaPackage).resolve("canvaskit-wasm/bin/full/canvaskit.wasm");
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

function get(pathname: string, encoding: string): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    http
      .get({ port, path: pathname, agent: false, headers: { "accept-encoding": encoding } }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      })
      .on("error", reject);
  });
}

const decoders: Record<string, (b: Buffer) => Buffer> = { br: brotliDecompressSync, gzip: gunzipSync, identity: (b) => b };

for (const [encoding, accept] of [["br", "gzip, deflate, br"], ["gzip", "gzip"], ["identity", "identity"]] as const) {
  test(`the app's own origin serves skia's CanvasKit wasm as ${encoding}, compressed once, for a year`, async () => {
    const res = await get(`${CANVASKIT_URL}canvaskit.wasm`, accept);
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"], "application/wasm");
    assert.equal(res.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(res.headers["content-encoding"] ?? "identity", encoding);
    assert.equal(Number(res.headers["content-length"]), res.body.length, "a whole body with its length, not a stream compressed per request");
    assert.match(String(res.headers.vary), /Accept-Encoding/);
    assert.deepEqual(decoders[encoding]!(res.body), readFileSync(skiaWasm));
  });
}

test("the served copy is the one skia resolves, at the version in CANVASKIT_URL", () => {
  const dir = canvasKitDir();
  assert.equal(dir, path.dirname(skiaWasm));
  assert.equal(JSON.parse(readFileSync(path.join(dir, "..", "..", "package.json"), "utf8")).version, CANVASKIT_VERSION);
});

test("a copy at another version than CANVASKIT_URL names refuses to be served", () => {
  const fake = mkdtempSync(path.join(tmpdir(), "murlan-skia-"));
  try {
    const kit = path.join(fake, "node_modules", "canvaskit-wasm");
    mkdirSync(path.join(kit, "bin", "full"), { recursive: true });
    writeFileSync(path.join(kit, "package.json"), JSON.stringify({ name: "canvaskit-wasm", version: "0.41.1" }));
    writeFileSync(path.join(kit, "bin", "full", "canvaskit.wasm"), "");
    writeFileSync(path.join(fake, "package.json"), JSON.stringify({ name: "@shopify/react-native-skia" }));
    assert.throws(() => canvasKitDir(path.join(fake, "package.json")), /0\.41\.1.*0\.41\.0|0\.41\.0.*0\.41\.1/);
  } finally {
    rmSync(fake, { recursive: true, force: true });
  }
});
