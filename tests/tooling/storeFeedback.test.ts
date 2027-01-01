import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { keyFile, readFeedback, token } from "../../scripts/store/feedback.ts";

const API = "https://api.appstoreconnect.apple.com";

test("the token is signed the way Apple checks it, for a team's key and a person's", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const read = (jwt: string) => jwt.split(".").slice(0, 2).map((part) => JSON.parse(Buffer.from(part, "base64url").toString()));
  const team = token({ id: "KEY", issuer: "ISSUER", pem }, 1_000_000);
  const [head, body, signature] = team.split(".");
  assert.ok(verify("sha256", Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url")));
  assert.deepEqual(read(team), [{ alg: "ES256", kid: "KEY", typ: "JWT" }, { iss: "ISSUER", iat: 1000, exp: 1900, aud: "appstoreconnect-v1" }]);
  assert.deepEqual(read(token({ id: "KEY", pem }, 1_000_000))[1], { sub: "user", iat: 1000, exp: 1900, aud: "appstoreconnect-v1" });
});

test("a key kept inside the repository is refused", () => {
  const root = path.resolve("/work/game");
  assert.throws(() => keyFile({}, root), /ASC_KEY_ID/);
  assert.throws(() => keyFile({ ASC_KEY_ID: "K", ASC_KEY_PATH: path.join(root, "keys", "a.p8") }, root), /never be committed/);
  assert.equal(keyFile({ ASC_KEY_ID: "K" }, root, path.resolve("/home/me")), path.resolve("/home/me/.appstoreconnect/private_keys/AuthKey_K.p8"));
});

const submission = (id: string, createdDate: string, more = {}) => ({ id, attributes: { createdDate, osVersion: "27.1", ...more }, relationships: { build: { data: { id: "b1" } } } });

/** App Store Connect with two pages of screenshots and two crashes, one without a log. */
function apple({ next = `${API}/v1/page2` } = {}) {
  const asked: { url: string; auth: string | null; method: string }[] = [];
  const included = [{ type: "builds", id: "b1", attributes: { version: "41" } }];
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    asked.push({ url, auth: new Headers(init.headers).get("authorization"), method: init.method ?? "GET" });
    if (url.startsWith("https://pictures.example/")) return new Response("PIXELS", { headers: { "content-type": "image/png" } });
    if (url.endsWith("/c1/crashLog")) return Response.json({ data: { attributes: { logText: "Thread 0 crashed" } } });
    if (url.endsWith("/crashLog")) return new Response("", { status: 404 });
    if (url.includes("betaFeedbackCrashSubmissions")) return Response.json({ data: [submission("c1", "2026-12-30T10:00:00Z"), submission("c2", "2026-12-01T10:00:00Z")], included, links: {} });
    if (url === `${API}/v1/page2`) return Response.json({ data: [submission("../s2", "2026-12-02T10:00:00Z")], included, links: {} });
    return Response.json({ data: [submission("s1", "2026-12-31T10:00:00Z", { comment: "cards\n\u001b[31moverlap", screenshots: [{ url: "https://pictures.example/1" }] })], included, links: { next } });
  }) as typeof fetch;
  return { asked, fetchFn };
}

const folderFor = (t: TestContext) => {
  const out = mkdtempSync(path.join(os.tmpdir(), "feedback-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  return out;
};

test("every page is read and saved once, newest first, and the token goes to Apple's API alone", async (t) => {
  const out = folderFor(t);
  const { asked, fetchFn } = apple();
  const lines = await readFeedback({ app: "1", bearer: "T", out, fetchFn });
  assert.deepEqual(lines.map((l) => l.slice(0, 10)), ["2026-12-31", "2026-12-30", "2026-12-02", "2026-12-01"]);
  assert.match(lines[0]!, /build 41 .*cards \[31moverlap/);
  assert.deepEqual(readdirSync(out).sort(), ["crash-2026-12-01-c2", "crash-2026-12-30-c1", "screenshot-2026-12-02-___s2", "screenshot-2026-12-31-s1"]);
  assert.equal(readFileSync(path.join(out, "screenshot-2026-12-31-s1", "1.png"), "utf8"), "PIXELS");
  assert.equal(readFileSync(path.join(out, "crash-2026-12-30-c1", "crash.txt"), "utf8"), "Thread 0 crashed");
  assert.ok(!existsSync(path.join(out, "crash-2026-12-01-c2", "crash.txt")));
  for (const { url, auth, method } of asked) assert.deepEqual([auth, method], [url.startsWith(API) ? "Bearer T" : null, "GET"], url);
  assert.ok(asked.every(({ url }) => !/email|tester/i.test(url)));

  const before = asked.length;
  await readFeedback({ app: "1", bearer: "T", out, fetchFn });
  assert.equal(asked.length - before, 3, "only the three lists are asked for again");
});

test("a next page on another address never sees the token", async (t) => {
  const { asked, fetchFn } = apple({ next: "https://elsewhere.example/v1" });
  await assert.rejects(readFeedback({ app: "1", bearer: "T", out: folderFor(t), fetchFn }), /another address/);
  assert.ok(asked.every(({ url }) => !url.startsWith("https://elsewhere")));
});

test("a refused key says what to check", async (t) => {
  const refuse = (status: number) => readFeedback({ app: "1", bearer: "T", out: folderFor(t), fetchFn: (async () => new Response("", { status })) as typeof fetch });
  await assert.rejects(refuse(401), /ASC_ISSUER_ID/);
  await assert.rejects(refuse(403), /role/);
});
