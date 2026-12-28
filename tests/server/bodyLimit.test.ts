// The explicit Express body limit (PLAN 4.6). Payload inventory: the largest
// legitimate body any route accepts is a maxed client-error report
// (shared/httpSchemas.ts ClientErrorSchema: 500 + 4000 + 4000 + 120 + 40
// chars, ~8.7 KB of ASCII, ~17 KB with two-byte characters throughout the
// stacks); a maxed bug report is ~2.3k chars and every auth body under 600.
// The limit sits above that with headroom and far below Express's 100 KB
// default, which no legitimate route comes near.
import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { __testables, BODY_LIMIT_BYTES } from "../../server/app.ts";
import { errorHandler } from "../../server/http/errorHandler.ts";
import { served } from "../helpers/served.ts";

async function withApp(run: (url: string, reached: () => number) => Promise<void>) {
  const app = express();
  __testables.setupBodyParsing(app);
  let reached = 0;
  app.post("/echo", (req, res) => {
    reached += 1;
    res.json({ bytes: Buffer.byteLength(JSON.stringify(req.body)) });
  });
  app.use(errorHandler);
  const site = await served(app);
  try {
    await run(site.url, () => reached);
  } finally {
    await site.close();
  }
}

const post = (url: string, body: string, contentType = "application/json") =>
  fetch(`${url}/echo`, { method: "POST", headers: { "content-type": contentType }, body });

test("the largest legitimate payload succeeds, multibyte stacks included", async () => {
  const report = {
    message: "m".repeat(500),
    stack: "é".repeat(4000),
    componentStack: "é".repeat(4000),
    screen: "s".repeat(120),
    platform: "ios",
    appVersion: "v".repeat(40),
  };
  const body = JSON.stringify(report);
  assert.ok(Buffer.byteLength(body) > 16_384, "the fixture really is past a 16 KB limit");
  assert.ok(Buffer.byteLength(body) < BODY_LIMIT_BYTES, "and inside the chosen one");
  await withApp(async (url, reached) => {
    const res = await post(url, body);
    assert.equal(res.status, 200);
    assert.equal(reached(), 1);
  });
});

test("an oversized JSON body is a 413 in the standard shape and reaches no handler", async () => {
  const body = JSON.stringify({ message: "x".repeat(BODY_LIMIT_BYTES) });
  await withApp(async (url, reached) => {
    const res = await post(url, body);
    assert.equal(res.status, 413);
    const payload = (await res.json()) as { code: string; message: string; params: object };
    assert.equal(payload.code, "PAYLOAD_TOO_LARGE");
    assert.ok(payload.message.length > 0);
    assert.deepEqual(payload.params, {});
    assert.equal(reached(), 0);
  });
});

test("malformed JSON is unchanged: a 400 in the standard shape", async () => {
  await withApp(async (url, reached) => {
    const res = await post(url, "{not json");
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { code: string }).code, "INVALID_PAYLOAD");
    assert.equal(reached(), 0);
  });
});

test("urlencoded bodies carry the same limit", async () => {
  await withApp(async (url, reached) => {
    const small = await post(url, "username=ana", "application/x-www-form-urlencoded");
    assert.equal(small.status, 200);
    const big = await post(url, `username=${"x".repeat(BODY_LIMIT_BYTES)}`, "application/x-www-form-urlencoded");
    assert.equal(big.status, 413);
    assert.equal(((await big.json()) as { code: string }).code, "PAYLOAD_TOO_LARGE");
    assert.equal(reached(), 1, "only the small body reached the handler");
  });
});
