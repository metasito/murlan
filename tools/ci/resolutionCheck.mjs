#!/usr/bin/env node
/**
 * Drawn width x scale against shipped pixels: a picture below the pixels it
 * is drawn at is blur a player sees. Sub-3x is allowed only as named debt
 * with a reason, and debt that no longer applies fails, so the list only
 * shrinks.
 *
 * What the tree itself decides is checked from the tree: a scale-variant
 * family (a.webp, a@2x.webp, a@3x.webp) names its drawn width in points as
 * its base copy's pixels, so its largest copy must reach 3x that. A family
 * topping out at @2x is determinably sub-3x and fails unnamed.
 *
 * Limitation, recorded rather than papered over: a single-copy picture's
 * drawn width lives in layout code, not in data this checker can read, so
 * those are covered only when named in NAMED_ENTRIES with the width they are
 * drawn at. No drawn width is invented here; an unnamed single-copy picture
 * is unchecked, not passed.
 *
 *   node tools/ci/resolutionCheck.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { imageSize, IMAGES_DIR, listImages } from "../../scripts/build/asset-budget.mjs";
import { isInvokedDirectly } from "../../scripts/lib/entry.mjs";

export const TARGET_SCALE = 3;

/** Single-copy pictures with a known drawn width: {file, drawnWidthPt}. */
export const NAMED_ENTRIES = [];

/** Named sub-3x debt: {file, reason}. Shrinks only by re-export. */
export const RESOLUTION_DEBT = [];

const VARIANT = /^(.*)@(\d+)x(\.(?:webp|png))$/i;


const shippedWidth = (imagesDir) => (file) => {
  try {
    return imageSize(fs.readFileSync(path.join(imagesDir, file)))?.width ?? null;
  } catch {
    return null;
  }
};

/**
 * Entries the tree decides: each variant family's largest copy, drawn at its
 * base copy's pixel width. An orphan variant (no base) is a problem, since
 * its drawn width is then unknowable and it would pass by not being looked at.
 */
export function variantEntries(imagesDir) {
  const files = listImages(imagesDir);
  const present = new Set(files);
  const read = shippedWidth(imagesDir);
  const families = new Map();
  const problems = [];
  for (const file of files) {
    const match = file.match(VARIANT);
    if (!match) continue;
    const base = `${match[1]}${match[3]}`;
    if (!present.has(base)) {
      problems.push(`${file}: no base copy ${base}, so its drawn width is unknowable`);
      continue;
    }
    const scale = Number(match[2]);
    if (scale !== 2 && scale !== 3) {
      problems.push(`${file}: @${scale}x is not a scale this checker judges — ship @2x/@3x or teach it the new scale`);
      continue;
    }
    if (!families.has(base) || families.get(base).scale < scale) {
      families.set(base, { file, scale });
    }
  }
  const entries = [...families.entries()].map(([base, largest]) => ({
    file: largest.file,
    drawnWidthPt: read(base),
  }));
  return { entries, problems };
}

/**
 * Every way `entries` ({file, drawnWidthPt}) fall below drawn x TARGET_SCALE
 * shipped pixels without named debt. `readWidth(file)` gives shipped px.
 */
export function checkResolution(entries, debt, readWidth) {
  if (!entries || entries.length === 0) {
    return ["no pictures named — nothing was checked"];
  }
  const problems = [];
  const debtByFile = new Map(debt.map((d) => [d.file, d]));
  for (const entry of entries) {
    const shipped = readWidth(entry.file);
    if (shipped === null || !(entry.drawnWidthPt > 0)) {
      problems.push(`${entry.file}: cannot read shipped pixels or drawn width`);
      continue;
    }
    const needed = entry.drawnWidthPt * TARGET_SCALE;
    const named = debtByFile.get(entry.file);
    if (shipped < needed && !named) {
      problems.push(
        `${entry.file}: shipped ${shipped}px, drawn ${entry.drawnWidthPt}pt needs ${needed}px at ${TARGET_SCALE}x — re-export or name it as debt`,
      );
    } else if (shipped < needed && !named.reason?.trim()) {
      problems.push(`${entry.file}: debt without a reason is not named debt`);
    } else if (shipped >= needed && named) {
      problems.push(`${entry.file}: named as debt but now meets ${TARGET_SCALE}x — remove the debt entry`);
    }
  }
  const namedFiles = new Set(entries.map((e) => e.file));
  for (const d of debt) {
    if (!namedFiles.has(d.file)) problems.push(`${d.file}: debt with no entry checked against it`);
  }
  return problems;
}

/** The whole tree: variant families plus named entries, against the debt list. */
export function checkTree(imagesDir, { entries = NAMED_ENTRIES, debt = RESOLUTION_DEBT } = {}) {
  const variants = variantEntries(imagesDir);
  const all = [...variants.entries, ...entries];
  return {
    problems: [...variants.problems, ...checkResolution(all, debt, shippedWidth(imagesDir))],
    checked: all.length,
  };
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  const { problems, checked } = checkTree(IMAGES_DIR);
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log(
    `Resolution holds: ${checked} pictures at ${TARGET_SCALE}x drawn width, ` +
      `${RESOLUTION_DEBT.length} named debt. Single-copy pictures are checked only when named in NAMED_ENTRIES.`,
  );
}
