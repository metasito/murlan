/**
 * Pictures of the running web app, with no Docker and no API: prints the saved paths and nothing else.
 *
 *   node scripts/shot.mjs <name...> [--phone|--desktop] [--motion]
 *   node scripts/shot.mjs --list
 *
 * A name is a table state of lib/captureStates.ts, a screen of app/, or a path (`/profile?view=numbers`).
 * `--motion` adds a folder of film frames: the throw or the lamp's swing on a table, the arrival on a screen.
 * Nobody is signed in. To press or interrupt something, write a check: docs/agents/play-check.md.
 */
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { expectedRouteKeys } from "./build/bundleRoutes.mjs";

// Node warns of every TypeScript module it parses, before a static import's own importer has run.
process.removeAllListeners("warning");
const { ALL_CAPTURE_STATES } = await import("../lib/captureStates.ts");
const { settled } = await import("../tests/e2e/helpers/settle.ts");
const { film, open, serve } = await import("./dev/play-check.mjs");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SIZES = { phone: { w: 874, h: 402 }, desktop: { w: 1440, h: 900 } };
/** Longer than any entrance; a screen that comes to rest is taken sooner. */
const SETTLE_CEILING_MS = 5_000;

/** Not screens that open on their own: an online table and a replay need a server, and `game` a deal, which the table states are. */
const NOT_ALONE = /\[|\/_|\/\+|^\.\/(bench|capture|game)\.|\)\/(game|room|replay)\./;
const NAMED = { "/index": ["home", "/"], "/(online)/index": ["hub", "/(online)"] };
const screens = new Map(
  expectedRouteKeys(path.join(ROOT, "app"))
    .filter((key) => !NOT_ALONE.test(key))
    .map((key) => key.replace(/^\.|\.tsx$/g, ""))
    .map((route) => NAMED[route] ?? [path.basename(route), `/${path.basename(route)}`])
);
const tables = new Map(ALL_CAPTURE_STATES.map(({ id, label }) => [id, label]));

const { values: flags, positionals: names } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(["list", "phone", "desktop", "motion"].map((name) => [name, { type: "boolean" }])),
});
if (flags.list) {
  console.log(`screens (nobody is signed in, so one that needs an account shows its sign-in): ${[...screens.keys()].join(" ")}\ntable states:`);
  for (const [id, label] of tables) console.log(`  ${id}: ${label}`);
  process.exit(0);
}
const unknown = names.filter((name) => !name.startsWith("/") && !screens.has(name) && !tables.has(name));
if (names.length === 0 || unknown.length > 0) {
  console.error(`${unknown.length > 0 ? `no such screen or state: ${unknown.join(", ")}` : "name a screen or a state"} (node scripts/shot.mjs --list)`);
  process.exit(1);
}

// The e2e build is the one that carries /capture. This exports it only when the tree has moved, and starts nothing.
const built = spawnSync(process.execPath, [path.join(ROOT, "scripts/dev/e2e-server.mjs"), "--export"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
if (built.status !== 0) {
  console.error(`the web export failed:\n${`${built.stdout}${built.stderr}`.slice(-3000)}`);
  process.exit(1);
}

const shots = path.join(tmpdir(), "murlan-shots");
mkdirSync(shots, { recursive: true });
const out = mkdtempSync(path.join(shots, "run-"));
const server = serve(path.join(ROOT, "dist-e2e"), 0);
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}`;
const size = flags.desktop ? "desktop" : "phone";
let browser;
try {
  const app = await open({ url, ...SIZES[size], reduced: !flags.motion, settle: 0 });
  browser = app.browser;
  const { page, errors } = app;
  // Signed out, as the server says it; left unanswered, every screen says the server is down.
  await page.route("**/api/auth/me", (route) => route.fulfill({ status: 401, json: {} }));
  for (const name of names) {
    const table = tables.has(name);
    const file = path.join(out, `${name.replace(/[^\w-]+/g, "_")}-${size}`);
    const arrive = async () => {
      await page.goto(url + (table ? `/capture?state=${name}` : (screens.get(name) ?? name)));
      await (table ? page.getByTestId("game-table") : page.getByRole("button").first()).waitFor();
    };
    if (flags.motion && !table) await film(page, file, arrive);
    else await arrive();
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    await settled(page, SETTLE_CEILING_MS, table ? '[data-testid="game-table"]' : undefined);
    await page.screenshot({ path: `${file}.png` });
    console.log(`${file}.png`);
    if (flags.motion && table) {
      const rethrow = page.getByRole("button", { name: "Throw the pile again" });
      const knob = (await rethrow.count()) > 0 ? rethrow : page.getByTestId(`capture-${name}`);
      await film(page, file, () => knob.click());
    }
    if (flags.motion) console.log(`${file}/`);
  }
  if (errors.length > 0) {
    console.error(`the page threw: ${[...new Set(errors)].join("; ")}`);
    process.exitCode = 1;
  }
} finally {
  await browser?.close();
  server.close();
}
