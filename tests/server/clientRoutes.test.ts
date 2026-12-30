// tests/server/clientRoutes.test.ts — an address the app has a screen for is a 200, any other a 404
// that still carries the app; the page names itself for a link preview and the files it names exist.
// The route list itself is pinned to app/ in tests/tooling/bundleRoutes.test.ts.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { __testables } from "../../server/app.ts";
import { CLIENT_ROUTES, isClientRoute } from "../../server/http/clientRoutes.ts";
import { Menu } from "../../lib/tokens.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const publicDir = path.join(repoRoot, "public");
const HOST = "cards.example.test";
let root = "";
const servers: http.Server[] = [];
const ports = { bare: 0, hosted: 0 };

async function listen(): Promise<number> {
  const app = express();
  __testables.configureWebBuild(app);
  const server = app.listen(0);
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  return (server.address() as AddressInfo).port;
}

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), "murlan-client-routes-"));
  // A dot directory: express's file sender refuses one anywhere in an absolute path.
  const cwd = path.join(root, ".checkout");
  mkdirSync(path.join(cwd, "dist"), { recursive: true });
  for (const entry of readdirSync(publicDir, { withFileTypes: true }))
    if (entry.isFile()) copyFileSync(path.join(publicDir, entry.name), path.join(cwd, "dist", entry.name));
  const configured = process.env.PUBLIC_HOST;
  process.chdir(cwd);
  try {
    delete process.env.PUBLIC_HOST;
    ports.bare = await listen();
    process.env.PUBLIC_HOST = HOST;
    ports.hosted = await listen();
  } finally {
    process.chdir(repoRoot);
    if (configured === undefined) delete process.env.PUBLIC_HOST;
    else process.env.PUBLIC_HOST = configured;
  }
});

after(async () => {
  for (const server of servers) await new Promise((resolve) => server.close(resolve));
  rmSync(root, { recursive: true, force: true });
});

function get(target: string, port = ports.bare, headers: http.OutgoingHttpHeaders = {}) {
  return new Promise<{ status: number; type: string; cache: string; etag: string; vary: string; robots: unknown; body: Buffer }>((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path: target, headers, agent: false }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            type: res.headers["content-type"] ?? "",
            cache: res.headers["cache-control"] ?? "",
            etag: res.headers.etag ?? "",
            vary: res.headers.vary ?? "",
            robots: res.headers["x-robots-tag"],
            body: Buffer.concat(chunks),
          })
        );
      })
      .on("error", reject);
  });
}

const isShell = (body: Buffer) => body.includes('<div id="root">');

test("every screen's address answers 200 with the app, its group named or not", async () => {
  const addresses = CLIENT_ROUTES.flatMap((route) => {
    const at = route.replace("[code]", "ABC123");
    return [at, at.replace("/(online)", "") || "/", `${at.replace(/\/$/, "")}/`];
  });
  for (const at of [...addresses, "/join/ABC123?from=chat", "/%28online%29/room", "/index.html"]) {
    const res = await get(at);
    assert.equal(res.status, 200, at);
    assert.match(res.type, /^text\/html/, at);
    assert.equal(res.cache, "no-cache", at);
    assert.ok(isShell(res.body), at);
  }
});

test("an address with no screen answers 404 and still carries the app", async () => {
  for (const at of ["/no-such-screen", "/missing.png", "/join", "/join/ABC123/more", "/lobbyx", "/_expo/static/js/web/gone.js"]) {
    const res = await get(at);
    assert.equal(res.status, 404, at);
    assert.ok(isShell(res.body), at);
  }
});

test("a malformed %-escape names no screen and is never a 500", async () => {
  for (const at of ["/%", "/%zz", "/join/%"]) {
    assert.equal(isClientRoute(at), false, at);
    const res = await get(at);
    assert.ok(res.status === 400 || res.status === 404, `${at} answered ${res.status}`);
  }
});

test("robots.txt, the manifest and every picture the page names are real files", async () => {
  const robots = await get("/robots.txt");
  assert.equal(robots.status, 200);
  assert.match(robots.type, /^text\/plain/);
  assert.match(robots.body.toString(), /^User-agent: \*/);

  const manifest = await get("/manifest.webmanifest");
  assert.match(manifest.type, /manifest\+json/);
  const { icons, theme_color } = JSON.parse(manifest.body.toString()) as { icons: { src: string; sizes: string }[]; theme_color: string };
  assert.equal(theme_color, Menu.night);
  const page = (await get("/")).body.toString();
  assert.ok(page.includes(`<meta name="theme-color" content="${Menu.night}" />`));

  const named = [
    ...icons.map(({ src, sizes }) => [src, ...sizes.split("x").map(Number)] as const),
    ["/apple-touch-icon.png", 180, 180] as const,
    ["/share-card.png", 1200, 630] as const,
  ];
  assert.ok(page.includes('rel="apple-touch-icon" href="/apple-touch-icon.png"'));
  for (const [src, width, height] of named) {
    assert.ok(existsSync(path.join(publicDir, src)), src);
    const { status, type, body } = await get(src);
    assert.equal(status, 200, src);
    assert.equal(type, "image/png", src);
    assert.deepEqual([body.readUInt32BE(16), body.readUInt32BE(20)], [width, height], src);
  }
});

test("the page describes itself for a link preview, with an absolute picture only where the host is known", async () => {
  for (const [port, image] of [[ports.bare, "/share-card.png"], [ports.hosted, `https://${HOST}/share-card.png`]] as const) {
    for (const at of ["/", "/index.html", "/join/ABC123"]) {
      const page = (await get(at, port)).body.toString();
      assert.match(page, /<meta name="description" content="[^"]+" \/>/);
      assert.ok(page.includes(`<meta property="og:image" content="${image}" />`), `${at}: ${page.match(/og:image" content="[^"]*"/)?.[0]}`);
    }
  }
});

test("every page stays out of search results, and a crawler may read that it does", async () => {
  for (const at of ["/", "/index.html", "/join/ABC123", "/no-such-screen", "/privacy", "/terms", "/licences"])
    assert.equal((await get(at)).robots, "noindex", at);
  assert.doesNotMatch((await get("/robots.txt")).body.toString(), /^Disallow: \/$/m);
});

const preview = (body: Buffer) => ["title", "url"].map((name) => body.toString().match(new RegExp(`<meta property="og:${name}" content="([^"]*)"`))?.[1]);
const PLAIN = ["Murlan Royale – The ultimate card game", `https://${HOST}/`];

test("Expo's placeholders are each there once, as many as it fills in", () => {
  const found = readFileSync(path.join(publicDir, "index.html"), "utf8").match(/%[A-Z_]+%/g) ?? [];
  assert.ok(found.length > 0);
  assert.deepEqual(found, [...new Set(found)]);
});

test("a link to a room is previewed by its code, in the language asked for, and any other page by the game's name", async () => {
  for (const [language, title] of [
    [undefined, "Join my room: ABC123"],
    ["en-GB,en;q=0.9", "Join my room: ABC123"],
    ["it-IT,it;q=0.9,en;q=0.5", "Entra nella mia stanza: ABC123"],
    ["sq", "Hajde në dhomën time: ABC123"],
  ] as const) {
    const asked = language ? { "Accept-Language": language } : {};
    for (const at of ["/join/ABC123", "/join/abc123", "/join/ABC123?from=chat"]) {
      const { body, vary, cache, etag } = await get(at, ports.hosted, asked);
      assert.deepEqual(preview(body), [title, `https://${HOST}/join/ABC123`], `${at} ${language}`);
      assert.match(vary, /Accept-Language/);
      assert.equal(cache, "no-cache");
      assert.equal((await get(at, ports.hosted, { ...asked, "If-None-Match": etag })).status, 304);
      assert.equal((await get(at, ports.hosted, { "Accept-Language": language === "sq" ? "it" : "sq", "If-None-Match": etag })).status, 200);
    }
  }
  assert.deepEqual(preview((await get("/join/ABC123")).body), ["Join my room: ABC123", "/join/ABC123"]);
  for (const at of ["/", "/lobby", "/join/ABC12", "/join/ABC1234", "/join/%22%3E%3Cb%3E", "/join/$1$1$1", "/join/ABC123/more"]) {
    const { body } = await get(at, ports.hosted, { "Accept-Language": "it" });
    assert.deepEqual(preview(body), PLAIN, at);
  }
});
