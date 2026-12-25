import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from "node:zlib";
import { servedWebBuild, type Answer } from "../helpers/served.ts";

const HASH = "0123456789abcdef0123456789abcdef";
const body = Buffer.from("console.log('murlan');".repeat(200));
const SHELL = `<!doctype html><title>shell</title>${"<p>the SPA shell</p>".repeat(200)}`;
const JS = `/_expo/static/js/web/entry-${HASH}.js`;
const NO_BR = `/_expo/static/js/web/other-${HASH}.js`;
let site: Awaited<ReturnType<typeof servedWebBuild>>;

before(async () => {
  site = await servedWebBuild(
    {
      "dist/index.html": SHELL,
      [`dist${JS}`]: body,
      [`dist${JS}.br`]: brotliCompressSync(body),
      [`dist${JS}.gz`]: gzipSync(body),
      [`dist${NO_BR}`]: body,
      [`dist${NO_BR}.gz`]: gzipSync(body),
      [`secret-${HASH}.json`]: "secret",
      [`secret-${HASH}.json.br`]: brotliCompressSync("secret"),
    },
    { compress: true }
  );
});

after(() => site.close());

const get = (p: string, accept?: string) => site.request(p, { headers: accept === undefined ? {} : { "accept-encoding": accept } });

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

test("a missing .br falls back to the plain file, and a refused br (q=0) is not served", async () => {
  const missing = await get(NO_BR, "br");
  assert.deepEqual(decode(missing), body);
  assert.notDeepEqual(missing.body, brotliCompressSync(body));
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
  assert.equal(decode(res).toString(), SHELL);
  assert.equal(res.headers["cache-control"], "no-cache");
});

test("HEAD answers with the encoding headers and no body", async () => {
  const res = await site.request(JS, { headers: { "accept-encoding": "br" }, method: "HEAD" });
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-encoding"], "br");
  assert.equal(Number(res.headers["content-length"]), brotliCompressSync(body).length);
  assert.equal(res.body.length, 0);
});

test("a Range request is answered from the encoded bytes", async () => {
  const res = await site.request(JS, { headers: { "accept-encoding": "br", range: "bytes=0-9" } });
  assert.equal(res.status, 206);
  assert.equal(res.headers["content-encoding"], "br");
  assert.deepEqual(res.body, brotliCompressSync(body).subarray(0, 10));
});

const decode = (res: Answer) =>
  ({ br: brotliDecompressSync, gzip: gunzipSync, undefined: (b: Buffer) => b })[String(res.headers["content-encoding"]) as "br"](res.body);

test("a path that is not the file never carries the file's encoding: a trailing slash gets the plain shell", async () => {
  const res = await get(`${JS}/`, "br");
  assert.equal(decode(res).toString(), SHELL);
  assert.doesNotMatch(String(res.headers["content-type"]), /javascript/);
});

test("an absolute-form request line is answered consistently, never an encoding label on other bytes", async () => {
  const res = await get(`${site.url}${JS}`, "br");
  assert.ok(decode(res).equals(body) || decode(res).toString() === SHELL);
});

test("a traversal to a planted .br beside dist is not served", async () => {
  for (const p of [`/_expo/../../secret-${HASH}.json`, `/_expo/..%2f..%2fsecret-${HASH}.json`, `/_expo/%2e%2e/%2e%2e/secret-${HASH}.json`]) {
    const res = await get(p, "br");
    assert.notEqual(decode(res).toString(), "secret", p);
    assert.doesNotMatch(String(res.headers["content-type"]), /json/, p);
  }
});
