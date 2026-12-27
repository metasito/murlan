/**
 * Whether an exported web bundle still matches the tree it was exported from,
 * so a local boot can serve it instead of re-exporting before it listens.
 *
 * The stamp is written into the dist directory after an export passes the
 * route and build-mark checks, and records when that export started plus the
 * `EXPO_PUBLIC_*` values babel inlined into it. The bundle is fresh only when
 * a stamp exists, its inlined env equals this boot's, and no bundle input is
 * newer than the export's start (a file edited mid-export is newer than the
 * bundle that may or may not carry it). Anything unreadable is stale: the
 * safe answer is always to export again.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export const STAMP = ".murlan-build-stamp.json";

/** Everything Metro can read into the web bundle, relative to the repo root. */
export const BUNDLE_INPUTS = [
  "app",
  "components",
  "context",
  "lib",
  "shared",
  "locales",
  "assets",
  "public",
  "modules",
  "plugins",
  "patches",
  "scripts/metro",
  "entry.ts",
  "app.json",
  "babel.config.js",
  "metro.config.js",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  // Expo reads these itself, so what they inline is not in this process's env.
  ".env",
  ".env.local",
  ".env.production",
  ".env.production.local",
  // Written by npm on install; a dependency change that leaves the lockfile
  // alone still moves this.
  "node_modules/.package-lock.json",
];

/**
 * The `EXPO_PUBLIC_*` values a build inlines, as the stamp records them.
 * @param {Record<string, string | undefined>} env
 */
export function inlinedEnv(env = process.env) {
  return Object.fromEntries(
    Object.keys(env)
      .filter((k) => k.startsWith("EXPO_PUBLIC_"))
      .sort()
      .map((k) => [k, env[k]])
  );
}

function newestInputMs(root, inputs) {
  let newest = 0;
  const visit = (abs) => {
    const st = statSync(abs);
    // Directory mtimes move when a file is added, removed or renamed in them,
    // which no surviving file's mtime would report.
    if (st.mtimeMs > newest) newest = st.mtimeMs;
    if (st.isDirectory()) for (const name of readdirSync(abs)) visit(path.join(abs, name));
  };
  for (const rel of inputs) {
    const abs = path.join(root, rel);
    if (existsSync(abs)) visit(abs);
  }
  return newest;
}

/**
 * True only when `distDir` holds a stamped bundle of the current tree under
 * the current inlined env. `inputs` is injectable for tests.
 * @param {string} root
 * @param {string} distDir
 * @param {Record<string, string | undefined>} env
 * @param {string[]} inputs
 */
export function distIsFresh(root, distDir, env = process.env, inputs = BUNDLE_INPUTS) {
  try {
    if (!existsSync(path.join(distDir, "index.html"))) return false;
    const stamp = JSON.parse(readFileSync(path.join(distDir, STAMP), "utf8"));
    if (typeof stamp.startedAt !== "number") return false;
    if (JSON.stringify(stamp.env ?? null) !== JSON.stringify(inlinedEnv(env))) return false;
    return newestInputMs(root, inputs) <= stamp.startedAt;
  } catch {
    return false;
  }
}

/**
 * Record a just-checked export. `startedAt` is when the export began, not when it finished.
 * @param {string} distDir
 * @param {number} startedAt
 * @param {Record<string, string | undefined>} env
 */
export function writeStamp(distDir, startedAt, env = process.env) {
  writeFileSync(path.join(distDir, STAMP), JSON.stringify({ startedAt, env: inlinedEnv(env) }));
}
