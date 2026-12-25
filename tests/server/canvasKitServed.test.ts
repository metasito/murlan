import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { brotliDecompressSync, gunzipSync, gzipSync } from "node:zlib";
import express from "express";
import { served, servedWebBuild } from "../helpers/served.ts";
import { canvasKitDir, mountCanvasKit } from "../../server/http/canvasKit.ts";
import { CANVASKIT_URL, CANVASKIT_VERSION } from "../../lib/canvaskit.ts";

// Skia's own resolution: the copy Metro bundles skia's CanvasKit loader from, which is not always the one hoisted to the root.
const skiaPackage = createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json");
const skiaWasm = createRequire(skiaPackage).resolve("canvaskit-wasm/bin/full/canvaskit.wasm");
let site: Awaited<ReturnType<typeof servedWebBuild>>;

before(async () => {
  site = await servedWebBuild({ "dist/index.html": "<!doctype html><title>the SPA shell</title>" }, { compress: true });
});

after(() => site.close());

const decoders: Record<string, (b: Buffer) => Buffer> = { br: brotliDecompressSync, gzip: gunzipSync, identity: (b) => b };

for (const [encoding, accept] of [["br", "gzip, deflate, br"], ["gzip", "gzip"], ["identity", "identity"]] as const) {
  test(`the app's own origin serves skia's CanvasKit wasm as ${encoding}, compressed once, for a year`, async () => {
    const res = await site.request(`${CANVASKIT_URL}canvaskit.wasm`, { headers: { "accept-encoding": accept } });
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"], "application/wasm");
    assert.equal(res.headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(res.headers["content-encoding"] ?? "identity", encoding);
    assert.equal(Number(res.headers["content-length"]), res.body.length, "a whole body with its length, not a stream compressed per request");
    assert.match(String(res.headers.vary), /Accept-Encoding/);
    assert.deepEqual(decoders[encoding]!(res.body), readFileSync(skiaWasm));
  });
}

test("a compression that failed is tried again on the next request, not served as a failure until restart", async (t) => {
  let calls = 0;
  const app = express();
  mountCanvasKit(app, canvasKitDir(), {
    gzip: async (raw) => {
      calls++;
      if (calls === 1) throw new Error("planted compression failure");
      return gzipSync(raw);
    },
  });
  app.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => void res.status(500).end());
  const { request, close } = await served(app);
  t.after(close);
  const wasm = () => request(`${CANVASKIT_URL}canvaskit.wasm`, { headers: { "accept-encoding": "gzip" } });
  const first = await wasm();
  const second = await wasm();
  assert.equal(first.status, 500);
  assert.equal(second.status, 200);
  assert.equal(calls, 2);
  assert.deepEqual(gunzipSync(second.body), readFileSync(skiaWasm));
});

test("the served copy is the one skia resolves, at the version in CANVASKIT_URL", () => {
  const dir = canvasKitDir();
  assert.equal(dir, path.dirname(skiaWasm));
  assert.equal(JSON.parse(readFileSync(path.join(dir, "..", "..", "package.json"), "utf8")).version, CANVASKIT_VERSION);
});

test("a copy at another version than CANVASKIT_URL names refuses to be served", () => {
  const fake = mkdtempSync(path.join(tmpdir(), "murlan-skia-"));
  try {
    mkdirSync(path.join(fake, "bin", "full"), { recursive: true });
    writeFileSync(path.join(fake, "package.json"), JSON.stringify({ name: "canvaskit-wasm", version: "0.41.1" }));
    writeFileSync(path.join(fake, "bin", "full", "canvaskit.wasm"), "");
    assert.throws(() => canvasKitDir(path.join(fake, "bin", "full", "canvaskit.wasm")), /0\.41\.1.*0\.41\.0|0\.41\.0.*0\.41\.1/);
  } finally {
    rmSync(fake, { recursive: true, force: true });
  }
});
