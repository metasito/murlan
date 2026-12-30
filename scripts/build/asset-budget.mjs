#!/usr/bin/env node
/**
 * Budgets as code for the pictures: per-screen image bytes and the largest
 * texture dimension, held at the measured baseline so growth is a reviewable
 * diff to SCREEN_BUDGETS rather than a silent export. A ratchet only
 * tightens on its own — raising a number here needs the reason in the commit.
 *
 * Screens are the asset groups under assets/images/ (home, room, table, …);
 * files at its root (icons, splash) are the `root` group. Bytes are the
 * shipped files, texture px the largest decoded dimension any one picture
 * reaches — the number GPU residency scales with.
 *
 *   node scripts/build/asset-budget.mjs
 *
 * Plain Node, no dependencies: PNG/WebP dimensions come from the headers.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isInvokedDirectly } from "../lib/entry.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const IMAGES_DIR = path.join(ROOT, "assets", "images");

/** @typedef {{ bytes: number, maxTexturePx: number }} ScreenBudget */
/** @typedef {{ bytes: number, files: number, maxTexturePx: number, widest: string | null }} MeasuredScreen */

/**
 * Measured with the menus' pictures in two sizes, 2026-12-27: 275 images,
 * 12,766,293 bytes in total, the table group 7,889,342 of it. The budget is
 * the measurement, not headroom over it — a budget above today's size is
 * permission to grow into it unreviewed.
 */
/** @type {Record<string, ScreenBudget>} */
export const SCREEN_BUDGETS = {
  cards: { bytes: 673_532, maxTexturePx: 1188 },
  home: { bytes: 1_406_870, maxTexturePx: 4096 },
  medals: { bytes: 83_440, maxTexturePx: 320 },
  reactions: { bytes: 74_738, maxTexturePx: 224 },
  room: { bytes: 2_039_862, maxTexturePx: 3204 },
  root: { bytes: 598_509, maxTexturePx: 1024 },
  table: { bytes: 7_889_342, maxTexturePx: 3520 },
};

/** Pixel dimensions from a PNG or WebP header, or null when unreadable. @param {Buffer} buf @returns {{ width: number, height: number } | null} */
export function imageSize(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const kind = buf.toString("ascii", 12, 16);
    if (kind === "VP8X") {
      return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
    }
    if (kind === "VP8L") {
      const bits = buf.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === "VP8 ") {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
  }
  return null;
}

const IMAGE = /\.(webp|png)$/i;
const ALLOWED_DOC = /(^|\/)README\.md$/;

/**
 * Every picture under `imagesDir`, relative and sorted. Anything else there
 * throws: a format this checker cannot measure (.avif, .gif, .jpg), a symlink
 * (its bytes live elsewhere), or a stray file would otherwise pass by not
 * being looked at (rule 49). README.md is the one named exception.
 */
export function listImages(imagesDir) {
  let entries;
  try {
    entries = fs.readdirSync(imagesDir, { recursive: true, withFileTypes: true });
  } catch {
    throw new Error(`No images at ${imagesDir} — nothing was checked.`);
  }
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const rel = path.relative(imagesDir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/");
    if (entry.isSymbolicLink()) throw new Error(`${rel}: a symlink under assets/images is not measured — ship the file itself.`);
    if (!entry.isFile()) throw new Error(`${rel}: not a regular file — nothing was checked for it.`);
    if (ALLOWED_DOC.test(rel)) continue;
    if (!IMAGE.test(entry.name)) throw new Error(`${rel}: not a measured picture format (webp/png) — convert it or teach imageSize its header.`);
    files.push(rel);
  }
  if (files.length === 0) throw new Error(`No images under ${imagesDir} — nothing was checked.`);
  return files.sort();
}

/**
 * Per-screen {bytes, files, maxTexturePx, widest} under `imagesDir`.
 * Throws when there is nothing to measure: a budget gate over an empty or
 * moved tree passes by not looking (rule 49).
 */
/** @param {string} imagesDir @returns {Record<string, MeasuredScreen>} */
export function measureAssets(imagesDir) {
  /** @type {Record<string, MeasuredScreen>} */
  const measured = {};
  for (const rel of listImages(imagesDir)) {
    const full = path.join(imagesDir, rel);
    const screen = rel.includes("/") ? rel.split("/")[0] : "root";
    const size = imageSize(fs.readFileSync(full));
    if (!size) throw new Error(`${rel}: cannot read image dimensions — nothing was checked for it.`);
    const group = (measured[screen] ??= { bytes: 0, files: 0, maxTexturePx: 0, widest: null });
    group.bytes += fs.statSync(full).size;
    group.files += 1;
    const px = Math.max(size.width, size.height);
    if (px > group.maxTexturePx) {
      group.maxTexturePx = px;
      group.widest = rel;
    }
  }
  return measured;
}

/** Every way the measured tree breaks its budgets. Empty is within budget. @param {Record<string, MeasuredScreen>} measured @param {Record<string, ScreenBudget>} [budgets] @returns {string[]} */
export function checkAssetBudgets(measured, budgets = SCREEN_BUDGETS) {
  const problems = [];
  for (const [screen, group] of Object.entries(measured)) {
    const budget = budgets[screen];
    if (!budget) {
      problems.push(`${screen}: no budget — name one in SCREEN_BUDGETS before shipping its pictures`);
      continue;
    }
    if (group.bytes > budget.bytes) {
      problems.push(`${screen}: ${group.bytes} image bytes over the ${budget.bytes} budget`);
    }
    if (group.maxTexturePx > budget.maxTexturePx) {
      problems.push(
        `${screen}: ${group.widest} is ${group.maxTexturePx}px, over the ${budget.maxTexturePx}px texture budget`,
      );
    }
  }
  for (const screen of Object.keys(budgets)) {
    if (!(screen in measured)) {
      problems.push(`${screen}: nothing measured — the group is gone or renamed, so its budget checks nothing`);
    }
  }
  return problems;
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const measured = measureAssets(IMAGES_DIR);
  for (const screen of Object.keys(measured).sort()) {
    const g = measured[screen];
    const b = SCREEN_BUDGETS[screen];
    console.log(
      `${screen.padEnd(10)} ${String(g.files).padStart(3)} images  ${g.bytes} bytes` +
        (b ? ` / ${b.bytes}` : "") +
        `  max texture ${g.maxTexturePx}px` +
        (b ? ` / ${b.maxTexturePx}px` : "") +
        `  (${g.widest})`,
    );
  }
  const problems = checkAssetBudgets(measured);
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log("Asset budgets hold at the measured baseline.");
}
