/**
 * Boots the exact stack the E2E suite drives: the disposable Postgres and Redis
 * dev stack, a fresh Expo web build, and the real Express server serving both —
 * the same static-bundle + API split production runs (server/app.ts
 * `configureWebBuild`), from `dist-e2e/` so a flagged build never sits
 * where a production server looks. Playwright's `webServer` config invokes this
 * directly; `npm run test:e2e` does not need its own orchestration.
 *
 * A stamped bundle that still matches the tree and the inlined env is reused
 * as-is (scripts/dev/distFresh.mjs), so a repeat boot listens without an
 * export; `--fresh` forces one. E2E_SKIP_BUILD=1 reuses dist-e2e/ unchecked,
 * which is how CI boots the bundle another job exported. `--export` makes
 * that build, checks it as a boot would, and starts nothing.
 *
 * EXPO_PUBLIC_E2E_FAST=1 is set before the build so lib/e2eConfig.ts, which every
 * offline and online pacing reads, bakes in a zero-delay bot/result pacing instead of
 * their production values (EXPO_PUBLIC_ vars are inlined at bundle build
 * time, not read at runtime — production builds never set this, so their
 * pacing is untouched). The AFK/disconnect-grace timers are the server's
 * own existing env knobs (server/socket/socket.ts), shortened the same way.
 *
 * `--play` (`npm run play`) boots the same stack with production pacing, into
 * dist/ on port 5000, to play it locally — on a phone, at http://<pc-ip>:5000.
 * `--play --api-only` skips the web bundle entirely for a native dev client
 * (iOS or Android) whose JS comes from Metro.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { ownerArg } from "../../tools/suites/browser/e2eOwner.mjs";
import { PLAY_PORT } from "../../tools/suites/browser/e2ePortRange.mjs";
import { assertBundleHasRoutes } from "./bundleRoutes.mjs";
import { assertMark } from "./e2eBuildMark.mjs";
import { distIsFresh, writeStamp } from "./distFresh.mjs";
import { exitWithParent } from "./parentWatch.mjs";
import { startBin, stopTree } from "../lib/proc.mjs";
import { routineRequest } from "./routineRequest.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLAY = process.argv.includes("--play");
const API_ONLY = process.argv.includes("--api-only"); // Native dev client: JS from Metro, server is API/socket only — no web export
const FRESH = process.argv.includes("--fresh");
if (API_ONLY && !PLAY) throw new Error("--api-only needs --play");
const EXPORT_ONLY = process.argv.includes("--export");
if (PLAY && EXPORT_ONLY) throw new Error("--export builds the E2E bundle; --play is a server");
const PORT = String(PLAY ? PLAY_PORT : 0);
const DEV_STACK = path.join(ROOT, "scripts", "dev", "dev-stack.mjs");
const DIST = PLAY ? "dist" : "dist-e2e";

const children = new Set();
// Two steps run at once, so one failing must not leave the other running with nobody waiting on it.
const STOP_GRACE_MS = 5_000;
async function stopTheRest(err) {
  await Promise.allSettled([...children].map((c) => stopTree(c.pid, { graceMs: STOP_GRACE_MS })));
  throw err;
}

if (!PLAY) {
  exitWithParent(async () => {
    await Promise.allSettled([...children].map((c) => stopTree(c.pid, { graceMs: STOP_GRACE_MS })));
    process.exit(1);
  });
}

/** `drop` takes lines out of what the child writes to stdout; the rest passes through as it comes. */
function run(cmd, args, { drop, capture } = {}) {
  return new Promise((resolve, reject) => {
    const piped = drop || capture;
    const child = startBin(cmd, args, { cwd: ROOT, stdio: piped ? ["inherit", "pipe", "inherit"] : "inherit" });
    children.add(child);
    if (piped)
      createInterface({ input: child.stdout }).on("line", (line) => {
        capture?.(line);
        if (!drop?.(line)) process.stdout.write(`${line}\n`);
      });
    child
      .on("error", reject)
      // "close" waits for the last of a piped stdout, which "exit" does not.
      .on(piped ? "close" : "exit", (code) => {
        children.delete(child);
        if (code === 0) resolve();
        else reject(new Error(`${cmd} ${args.join(" ")} exited with code ${code}`));
      });
  });
}

/**
 * Where the dev stack actually put Postgres and Redis, asked rather than recomputed.
 *
 * The container moves to another port when something else already holds the
 * default (#580, and the CI shard that died for it), so a URL built here from
 * the same environment `up` started with can name a port nothing is listening
 * on. `up` prints where it settled; this fallback asks the container again
 * (`dev-stack env`) when that line was not seen.
 */
function stackUrls() {
  const r = spawnSync(process.execPath, [DEV_STACK, "env"], { cwd: ROOT, encoding: "utf8" });
  const read = (name) => (r.stdout ?? "").match(new RegExp(`^${name}=(.+)$`, "m"))?.[1]?.trim();
  const urls = { DATABASE_URL: read("DATABASE_URL"), REDIS_URL: read("REDIS_URL") };
  if (r.status !== 0 || !urls.DATABASE_URL || !urls.REDIS_URL) {
    throw new Error(`dev-stack env did not report a database and a Redis: ${r.stderr || r.stdout}`);
  }
  return urls;
}

if (!PLAY) {
  process.env.EXPO_PUBLIC_E2E_FAST = "1";
  process.env.MURLAN_AFK_TIMEOUT_MS ??= "5000";
  process.env.MURLAN_DISCONNECT_GRACE_MS ??= "5000";
}

const distDir = path.join(ROOT, DIST);
// E2E_SKIP_BUILD is CI's contract: reuse the other job's bundle unchecked, stamp or no stamp.
const skipBuild = !FRESH && process.env.E2E_SKIP_BUILD === "1" && existsSync(path.join(distDir, "index.html"));
const reuseFresh = !API_ONLY && !FRESH && !skipBuild && distIsFresh(ROOT, distDir);
const buildStartedAt = Date.now();
const build =
  API_ONLY || skipBuild || reuseFresh
    ? Promise.resolve()
    : // The installed CLI directly: npx adds its own resolve-and-spawn on every boot.
      // No --clear: metro.config.js keys the transform cache on the checkout and the
      // EXPO_PUBLIC_* values, so a flagged build cannot leak into an unflagged one.
      run(process.execPath, [
        // Resolved, not joined onto ROOT: a git worktree has no node_modules of its own.
        fileURLToPath(import.meta.resolve("expo/bin/cli")),
        "export", "--platform", "web", "--output-dir", DIST,
      ]);
console.log(
  `[server] starting Docker Postgres+Valkey${API_ONLY ? " (api-only, no web export)" : reuseFresh || skipBuild ? ` (reusing ${DIST}/, --fresh re-exports)` : " + web export"}…`
);
// `up` ends with "ready on postgres://… and redis://…": the settled ports, no second spawn to ask.
let settled = null;
const stackUp = EXPORT_ONLY
  ? Promise.resolve()
  : run(process.execPath, [DEV_STACK, "up"], {
      capture: (line) => {
        const m = line.match(/^ready on (postgres:\/\/\S+) and (redis:\/\/\S+)$/);
        if (m) settled = { DATABASE_URL: m[1], REDIS_URL: m[2] };
      },
    });
await Promise.all([stackUp, build]).catch(stopTheRest);
console.log("[server] Docker stack up; starting game server…");

// A fresh-stamped bundle passed both checks when it was stamped, against this same tree and env.
if (!API_ONLY && !reuseFresh) {
  assertBundleHasRoutes(distDir, path.join(ROOT, "app"));
  assertMark(PLAY ? "--absent" : "--present", [distDir]);
  if (!skipBuild) writeStamp(distDir, buildStartedAt);
}
if (EXPORT_ONLY) process.exit(0);

Object.assign(process.env, settled ?? stackUrls());
// --play listens on the LAN, where secrets published in this repo would let anyone forge a session.
process.env.SESSION_COOKIE_SECRET = PLAY ? randomBytes(32).toString("hex") : "e2e-test-secret";
process.env.SOCKET_TICKET_SECRET = PLAY ? randomBytes(32).toString("hex") : "e2e-test-secret";
process.env.RATE_LIMIT_SECRET = PLAY ? randomBytes(32).toString("hex") : "e2e-test-secret";
process.env.PORT = PORT;
process.env.MURLAN_WEB_DIST = API_ONLY ? "dist-none-api-only" : DIST; // never serve a stale bundle api-only

await run(process.execPath, [path.join(ROOT, "server", "index.ts"), ...(PLAY ? [] : [ownerArg(process.pid)])], PLAY ? {} : { drop: routineRequest }).catch((error) => {
  console.error('[server] stopped. If it says "Database schema does not match", the local test database is an older version\'s: `node scripts/dev/dev-stack.mjs down` removes it with its accounts and matches, and the next start makes a new one.');
  throw error;
});
