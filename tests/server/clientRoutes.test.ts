// tests/server/clientRoutes.test.ts — an address the app has a screen for is a 200, any other a 404
// that still carries the app; the page names itself for a link preview and the files it names exist.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { __testables } from "../../server/app.ts";
import { CLIENT_ROUTES } from "../../server/http/clientRoutes.ts";
import { expectedRouteKeys } from "../../scripts/bundleRoutes.mjs";
import { Colors } from "../../lib/tokens.ts";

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

function get(target: string, port = ports.bare) {
  return new Promise<{ status: number; type: string; cache: string; body: Buffer }>((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path: target, agent: false }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"] ?? "", cache: res.headers["cache-control"] ?? "", body: Buffer.concat(chunks) })
        );
      })
      .on("error", reject);
  });
}

const isShell = (body: Buffer) => body.includes('<div id="root">');

test("the route list is the screens under app/, no more and no fewer", () => {
  const screens = expectedRouteKeys(path.join(repoRoot, "app"))
    .map((key: string) => key.slice(1).replace(/\.tsx?$/, ""))
    .filter((route: string) => !/\/(_layout|\+[^/]+)$/.test(route))
    .map((route: string) => route.replace(/\/index$/, "") || "/");
  assert.ok(screens.length > 15, `only ${screens.length} screens found`);
  assert.deepEqual([...CLIENT_ROUTES].sort(), screens.sort());
});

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

test("robots.txt, the manifest and every picture the page names are real files", async () => {
  const robots = await get("/robots.txt");
  assert.equal(robots.status, 200);
  assert.match(robots.type, /^text\/plain/);
  assert.match(robots.body.toString(), /^User-agent: \*/);

  const manifest = await get("/manifest.webmanifest");
  assert.match(manifest.type, /manifest\+json/);
  const { icons, theme_color } = JSON.parse(manifest.body.toString()) as { icons: { src: string; sizes: string }[]; theme_color: string };
  assert.equal(theme_color, Colors.bg);
  const page = (await get("/")).body.toString();
  assert.ok(page.includes(`<meta name="theme-color" content="${Colors.bg}" />`));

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
      assert.match(page, /<meta property="og:title"/);
      assert.ok(page.includes(`<meta property="og:image" content="${image}" />`), `${at}: ${page.match(/og:image" content="[^"]*"/)?.[0]}`);
    }
  }
});
