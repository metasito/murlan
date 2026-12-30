#!/usr/bin/env node
// web.mjs <out dir> <dir of exports> [cell or browser,…] [export,…]: plays the `realTable` bench in headed browsers on this Mac.
// Without a list of exports it plays `before` against `now`; with one, only what lands, once in each and in the first again at the end.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "@playwright/test";
import { COLLECTOR_PORT, createCollector } from "../../../scripts/bench/diagnostics-collector.mjs";
import { readTrace } from "./trace.mjs";

const [OUT, DISTS, ONLY = "chrome,webkit", LIST = ""] = process.argv.slice(2);
const ARMS = LIST.split(",").filter(Boolean);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PHONE = { viewport: { width: 852, height: 393 }, deviceScaleFactor: 3 };
const RUN_MS = 300_000;
const TABLE = "scenario=realTable&rounds=2";
const TABLE_TRACED = "scenario=realTable&rounds=1&play=0";
const LANDINGS = "scenario=realTable&rounds=6";
const LANDINGS_TRACED = "scenario=realTable&rounds=2";
const PROOF = "scenario=surfaceProof";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".avif": "image/avif", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".ttf": "font/ttf", ".wasm": "application/wasm" };
const TRACED = ["toplevel", "blink.user_timing", "devtools.timeline", "devtools.timeline.frame", "disabled-by-default-devtools.timeline", "cc", "viz", "gpu", "disabled-by-default-gpu.device", "disabled-by-default-gpu.service"];

const serving = { dist: "", collector: null };
const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/log") return serving.collector.emit("request", req, res);
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (url.startsWith("/api")) return res.writeHead(404, { "content-type": "application/json" }).end("{}");
  const asked = path.join(serving.dist, path.normalize(url));
  const file = existsSync(asked) && statSync(asked).isFile() ? asked : path.join(serving.dist, "index.html");
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": file.endsWith(".html") ? "no-store" : "max-age=3600" });
  createReadStream(file).pipe(res);
});

const steady = ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"];
const ALL = [
  { name: "chrome", browser: "chrome", repeat: 2 },
  { name: "chrome-free", browser: "chrome", args: ["--disable-frame-rate-limit", "--disable-gpu-vsync"], repeat: 1 },
  { name: "chrome-cpu4", browser: "chrome", slow: 4, repeat: 1 },
  { name: "chrome-nogpu", browser: "chrome", args: ["--disable-gpu"], repeat: 1 },
  { name: "chrome-traced", browser: "chrome", traced: true, repeat: 1 },
  { name: "webkit", browser: "webkit", repeat: 2 },
  { name: "chrome-proof", browser: "chrome", query: PROOF, points: ["now"], repeat: 1 },
  { name: "chrome-proof-traced", browser: "chrome", query: PROOF, points: ["now"], traced: true, repeat: 1 },
  { name: "webkit-proof", browser: "webkit", query: PROOF, points: ["now"], repeat: 1 },
];
const LANDED = [
  { name: "chrome", browser: "chrome" },
  { name: "webkit", browser: "webkit" },
  { name: "chrome-ganesh", browser: "chrome", args: ["--disable-features=SkiaGraphite"], points: ARMS.slice(0, 1) },
  { name: "chrome-traced", browser: "chrome", traced: true, query: LANDINGS_TRACED, points: ARMS },
].map((cell) => ({ query: LANDINGS, points: [...ARMS, ARMS[0]], repeat: 1, ...cell }));
const CELLS = (ARMS.length ? LANDED : ALL).filter((cell) => ONLY.split(",").includes(cell.browser) || ONLY.split(",").includes(cell.name));

const launch = (cell) =>
  cell.browser === "webkit" ? webkit.launch({ headless: false }) : chromium.launch({ channel: "chrome", headless: false, args: [...steady, ...(cell.args ?? [])] });

const proved = new Set();

async function proveGpu(cell, browser) {
  proved.add(cell.name);
  const page = await browser.newPage();
  const gl = await page.evaluate(() => {
    const context = document.createElement("canvas").getContext("webgl");
    const info = context?.getExtension("WEBGL_debug_renderer_info");
    return context ? context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER) : "no WebGL";
  });
  let status = "";
  if (cell.browser === "chrome") {
    await page.goto("chrome://gpu");
    await page.waitForTimeout(3000);
    status = await page.evaluate(() => {
      const text = (root) => [...root.childNodes].map((n) => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 && !/^(STYLE|SCRIPT)$/.test(n.tagName) ? `${text(n.shadowRoot ?? n)}\n` : "")).join("");
      return text(document.body);
    });
    writeFileSync(path.join(OUT, `gpu-${cell.name}.txt`), status);
    status = status.split("\n").map((l) => l.trim()).filter((l) => /^(Canvas|Compositing|Rasterization|Direct Rendering|OpenGL|WebGL|Skia Graphite|GL_RENDERER|Multiple Raster)/i.test(l)).slice(0, 14).join(" ; ");
  }
  await page.close();
  console.log(`GPU ${cell.name}: ${browser.version()} | ${gl} | ${status}`);
}

async function play(cell, point, rep) {
  const label = `${cell.name}.${point}.${rep}`;
  const record = path.join(OUT, `${label}.ndjson`);
  Object.assign(serving, { dist: path.join(DISTS, point), collector: createCollector(record) });
  const browser = await launch(cell);
  const sampler = spawn("python3", [path.join(HERE, "threads.py"), path.join(OUT, `${label}.threads.ndjson`), cell.browser === "webkit" ? "WebKit|Playwright" : "Google Chrome"], { stdio: "inherit" });
  try {
    if (rep === 0 && !proved.has(cell.name)) await proveGpu(cell, browser);
    const page = await (await browser.newContext(PHONE)).newPage();
    page.on("pageerror", (e) => console.log(`${label} page error: ${String(e).slice(0, 300)}`));
    if (cell.slow) await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: cell.slow });
    const trace = path.join(OUT, `${label}.trace.json`);
    if (cell.traced) await browser.startTracing(page, { path: trace, categories: TRACED });
    await page.goto(`http://127.0.0.1:${COLLECTOR_PORT}/bench?host=127.0.0.1&capture=0&${cell.query ?? (cell.traced ? TABLE_TRACED : TABLE)}`);
    const said = (what) => existsSync(record) && what.test(readFileSync(record, "utf8"));
    const ended = () => said(/"k":"run"[^\n]*"phase":"end"/);
    const deadline = Date.now() + RUN_MS;
    let shot = false;
    while (!ended() && Date.now() < deadline) {
      await page.waitForTimeout(1000);
      if (!shot && said(/"name":"bomb"/)) {
        shot = true;
        await page.screenshot({ path: path.join(OUT, `${label}.png`) }).catch(() => {});
      }
    }
    if (cell.traced) {
      await browser.stopTracing();
      writeFileSync(path.join(OUT, `${label}.trace-summary.json`), JSON.stringify(readTrace(JSON.parse(readFileSync(trace, "utf8"))), null, 1));
    }
    console.log(`${label}: ${ended() ? "done" : "NEVER ENDED"}`);
    return ended();
  } finally {
    sampler.kill();
    await browser.close();
  }
}

mkdirSync(OUT, { recursive: true });
await new Promise((resolve) => server.listen(COLLECTOR_PORT, "127.0.0.1", resolve));
let failed = 0;
for (const cell of CELLS) {
  for (let rep = 0; rep < cell.repeat; rep++) {
    const points = rep % 2 ? ["now", "before"] : (cell.points ?? ["before", "now"]);
    for (const [i, point] of points.entries()) {
      const played = await play(cell, point, points.indexOf(point) < i ? rep + 1 : rep).catch((e) => console.log(`${cell.name}.${point}: ${e}`));
      if (!played) failed++;
    }
  }
}
process.exit(failed ? 1 : 0);
