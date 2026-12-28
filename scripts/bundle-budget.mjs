#!/usr/bin/env node
// Fails when the web bundle's gzipped JS crosses the committed budget.
//
// #95 chose a whole visual direction on the promise that the web bundle stays
// under ~1 MB gzipped, and nothing enforced it — the next dependency to add
// 400 KB would have landed silently and been found by a player on mobile data.
//
// Gzip rather than raw bytes: raw is not what anyone downloads, and the two
// diverge by more than a factor of three. Plain Node, no dependencies, so
// whatever runs the build still needs nothing installed.
//
// Run with: node scripts/bundle-budget.mjs
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { isInvokedDirectly } from "./lib/entry.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

/**
 * The ceiling from #95, in bytes of gzipped JS. Deliberately above today's
 * measured size rather than at it: a budget that fails on the first honest
 * commit gets raised reflexively and then means nothing.
 *
 * One committed number on purpose — raising it is a reviewable diff that shows
 * up in `git log`, not an environment variable someone can set in passing.
 */
// 930 -> 945 (2026-12-27): the accessibility/saves/fair-bots group measured
// 932.0 KB gzipped on the merge tree — the two-slot save store, the settings
// envelope, team shape marks and the reduce-flashes choice are first-load
// code by nature. 945 keeps ~13 KB of headroom under #95's ~1 MB promise.
export const BUDGET_BYTES = 945 * 1024;

/** What loads after the first paint, the table in it. It measured 411 KB with the redesign's exchange, reactions and effects; the owner raised it from 420,000 bytes on 2026-12-28 and holds it under 1 MB. */
export const DEFERRED_BUDGET_BYTES = 470_000;

export const DIST_DIR = path.join(ROOT, "dist");
export const BUNDLE_DIR = path.join(DIST_DIR, "_expo", "static", "js", "web");

/** A string of `canvaskit-wasm`'s loader that minification keeps: the file it fetches. */
export const CANVASKIT_MARK = "canvaskit.wasm";

/**
 * Gzipped size of every .js file in `dir`, or of those `only` accepts.
 *
 * Throws on a directory with no JS in it. A size gate that silently measures
 * nothing is a gate that always passes — the one failure mode that makes the
 * whole check worthless.
 */
export function gzippedJsSize(dir, only = () => true) {
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    throw new Error(`No web bundle at ${dir} — run \`npm run expo:web:build\` first.`);
  }
  const files = entries.filter((f) => f.endsWith(".js") && only(f));
  if (files.length === 0) {
    throw new Error(`No .js files in ${dir} — nothing to measure, so nothing was checked.`);
  }
  let total = 0;
  for (const file of files) {
    total += zlib.gzipSync(fs.readFileSync(path.join(dir, file))).length;
  }
  return { total, files: files.length };
}

/** The bundle files `index.html` loads itself — everything else is fetched on demand. */
export function firstLoadFiles(distDir) {
  const html = fs.readFileSync(path.join(distDir, "index.html"), "utf8");
  const files = [...html.matchAll(/<script[^>]+src="[^"]*\/([^/"]+\.js)"/g)].map((m) => m[1]);
  if (files.length === 0) throw new Error(`index.html loads no script — nothing was checked.`);
  return new Set(files);
}

/** No JS file may carry CanvasKit's loader: the table draws nothing through Skia. */
export function canvasKitCheck(dir) {
  const carrying = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".js") && fs.readFileSync(path.join(dir, f), "utf8").includes(CANVASKIT_MARK));
  return carrying.length
    ? { ok: false, message: `CanvasKit is back in the web bundle (docs/BUNDLE.md): ${carrying.join(", ")}` }
    : { ok: true, message: "No bundle file carries CanvasKit." };
}

/** Syntax Safari before 16.4 refuses, and the whole file with it: a lookbehind, and a class's static block. */
const NEWER_THAN_SAFARI_15 = /\(\?<[=!]|\bstatic\s*\{/;

/** Every JS file parses on Safari 15, the dependencies' code too: `murlan/old-safari-parses` reads only our own. */
export function oldSafariCheck(dir) {
  const refused = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".js"))
    .flatMap((f) => {
      const code = fs.readFileSync(path.join(dir, f), "utf8");
      const at = code.search(NEWER_THAN_SAFARI_15);
      return at < 0 ? [] : [`${f}: …${code.slice(Math.max(0, at - 40), at + 40)}…`];
    });
  return refused.length
    ? { ok: false, message: `Safari 15 cannot parse, so draws nothing:\n  ${refused.join("\n  ")}` }
    : { ok: true, message: "Every bundle file parses on Safari 15." };
}

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

/** The verdict and the numbers behind it — enough to act on without re-running. */
export function report(total, files, budget = BUDGET_BYTES, label = "Web bundle") {
  const delta = total - budget;
  if (delta > 0) {
    return {
      over: true,
      message:
        `${label} is over budget.\n` +
        `  measured: ${kb(total)} gzipped, across ${files} JS file(s)\n` +
        `  budget:   ${kb(budget)}\n` +
        `  over by:  ${kb(delta)}\n\n` +
        `Reduce the bundle, or raise the budget in scripts/bundle-budget.mjs\n` +
        `with a reason — it is committed so that raising it is reviewable.`,
    };
  }
  const tight = -delta < budget * 0.02;
  return {
    over: false,
    message:
      `${label} is within budget.\n` +
      `  measured: ${kb(total)} gzipped, across ${files} JS file(s)\n` +
      `  budget:   ${kb(budget)}\n` +
      `  headroom: ${kb(-delta)}` +
      (tight ? `\n  headroom is under 2% of the budget: the next honest commit fails here, so make room or raise the budget with a reason in the same change.` : ""),
  };
}

/** A sentence only this language's catalogue has, in letters no minifier escapes. */
export const CATALOG_MARKS = { it: "Gioca le carte selezionate", sq: "Luaj letrat e zgjedhura" };

/** Every language but English is downloaded when it is chosen: in some file, and in none of the first load's. */
export function catalogCheck(dir, first) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js"));
  const problems = Object.entries(CATALOG_MARKS).flatMap(([locale, mark]) => {
    const carrying = files.filter((f) => fs.readFileSync(path.join(dir, f), "utf8").includes(mark));
    if (carrying.length === 0) return [`no file carries ${locale}`];
    return carrying.filter((f) => first.has(f)).map((f) => `the first load carries ${locale} in ${f}`);
  });
  return problems.length
    ? { ok: false, message: `The languages are not downloaded on demand (shared/catalogs.web.ts): ${problems.join(", ")}` }
    : { ok: true, message: "The first load carries English alone." };
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const first = firstLoadFiles(DIST_DIR);
  const initial = gzippedJsSize(BUNDLE_DIR, (f) => first.has(f));
  if (initial.files !== first.size) throw new Error(`index.html loads ${first.size} scripts, ${initial.files} are in the bundle.`);
  const verdicts = [report(initial.total, initial.files, BUDGET_BYTES, "The web first load")];
  const deferred = gzippedJsSize(BUNDLE_DIR, (f) => !first.has(f));
  verdicts.push(report(deferred.total, deferred.files, DEFERRED_BUDGET_BYTES, "Deferred web JS"));
  const canvasKit = canvasKitCheck(BUNDLE_DIR);
  for (const v of verdicts) console.log(v.message);
  console.log(canvasKit.message);
  const languages = catalogCheck(BUNDLE_DIR, first);
  console.log(languages.message);
  const oldSafari = oldSafariCheck(BUNDLE_DIR);
  console.log(oldSafari.message);
  if (verdicts.some((v) => v.over) || !canvasKit.ok || !languages.ok || !oldSafari.ok) process.exit(1);
}
