/**
 * Operates the web build at its shipped pace, with no Docker and no API: what docs/agents/play-check.md asks for.
 *
 *   npx expo export --platform web
 *   node scripts/play-check.mjs dist 4600     serves it; /api answers 503, so home says the server is not answering
 *
 * A still of a screen or a table state needs no script: `node scripts/shot.mjs --list`.
 * A check is a script that imports the driver below:
 *   import { open, toTable, film } from "<repo>/scripts/play-check.mjs"
 */
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { TUTORIAL_SEEN_KEY } from "../lib/storageKeys.ts";

const TYPES = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm",
  ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".mp3": "audio/mpeg", ".webm": "audio/webm", ".flac": "audio/flac",
};

/** Kept for good, as the server says it (`server/http/precompressed.ts`): a browser that keeps none draws a blank where a sharp picture takes a small one's place. */
const HASHED = /\.[0-9a-f]{16,}\.\w+$|-[0-9a-f]{16,}\.js$/;

/** The file a path is answered with, a page of the app for any that is none; null outside the build. */
export function fileFor(root, pathname) {
  const file = path.join(root, pathname);
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  if (existsSync(file) && !statSync(file).isDirectory()) return file;
  return existsSync(`${file}.html`) ? `${file}.html` : path.join(root, "index.html");
}

export function serve(root, port) {
  return http
    .createServer((req, res) => {
      const { pathname } = new URL(req.url, "http://localhost");
      // Signed out, as the server says it. Said here and not by `page.route`, which turns the browser's cache off.
      if (pathname === "/api/auth/me") return res.writeHead(401, { "content-type": "application/json" }).end("{}");
      if (/^\/(api|socket\.io)\b/.test(pathname)) return res.writeHead(503).end();
      const file = fileFor(root, decodeURIComponent(pathname));
      if (!file) return res.writeHead(403).end();
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", ...(HASHED.test(file) && { "cache-control": "public, max-age=31536000, immutable" }) });
      createReadStream(file).pipe(res);
    })
    .listen(port, "127.0.0.1");
}

/** Home on a landscape phone, the tutorial behind it. `settle`: how long it has stood; 0 presses into the opening. `cpu`: times slower. */
export async function open({ url = "http://127.0.0.1:4600", w = 874, h = 402, dpr = 2, locale = "en-GB", reduced = false, cpu = 1, settle = 2500 } = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, locale, hasTouch: true, reducedMotion: reduced ? "reduce" : "no-preference" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((key) => localStorage.setItem(key, "1"), TUTORIAL_SEEN_KEY);
  if (cpu > 1) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: cpu });
  await page.goto(url);
  await page.getByTestId("home-hero").waitFor();
  await page.waitForTimeout(settle);
  return { browser, page, errors };
}

/** From home to a table of four, dealt against bots. */
export async function toTable(page) {
  await page.getByTestId("home-hero").click();
  await page.getByRole("button", { name: /^(Start|Inizia|Fillo)/ }).first().click();
  await page.getByTestId("game-table").waitFor();
}

/**
 * The frames drawn while `act` runs and for `ms` after, as `dir/<n>_<ms>ms.jpg`. A frame missing is this machine's; a wrong one is the app's.
 * No screenshot inside `act`: from it on the film is drawn too high, over a white strip the page does not have.
 */
export async function film(page, dir, act, ms = 1500) {
  mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  let count = 0;
  let from;
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    from ??= metadata.timestamp;
    const at = Math.round((metadata.timestamp - from) * 1000);
    writeFileSync(path.join(dir, `${String(count++).padStart(3, "0")}_${at}ms.jpg`), Buffer.from(data, "base64"));
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 80 });
  await act();
  await page.waitForTimeout(ms);
  await cdp.send("Page.stopScreencast");
  if (count === 0) throw new Error(`${dir}: nothing was drawn, so nothing was filmed`);
  return count;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dist, port] = process.argv.slice(2);
  if (!dist || !existsSync(path.join(dist, "index.html"))) throw new Error("usage: node scripts/play-check.mjs <exported web build> [port]");
  const server = serve(path.resolve(dist), Number(port ?? 4600));
  server.on("listening", () => console.log(`http://127.0.0.1:${server.address().port}`));
}
