#!/usr/bin/env node
// Prints the installed sizes of production dependencies under node_modules/,
// sorted largest-first. They vary with the install, so none is committed;
// docs/engineering/BUNDLE.md says how to read them.
//
// Sizes here are raw bytes, and this reports sources rather than output: the
// built web bundle's gzipped ceiling is enforced separately, and in CI, by
// scripts/build/bundle-budget.mjs.
//
// Plain Node, no dependencies. Run with: node scripts/build/bundle-report.mjs

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const require = createRequire(import.meta.url);

/**
 * A dependency's own install directory — found by resolving its entry point
 * and walking up to the nearest package.json whose name matches, not by
 * joining `ROOT + "node_modules" + name`: a git worktree has no
 * `node_modules` of its own and depends on Node's ancestor lookup finding
 * the real one. `null` when the package cannot be resolved at all.
 */
function resolvePackageDir(name) {
  let entry;
  try {
    entry = require.resolve(name);
  } catch {
    return null;
  }
  let dir = path.dirname(entry);
  for (;;) {
    const pkgJsonPath = path.join(dir, "package.json");
    if (fs.existsSync(pkgJsonPath)) {
      try {
        if (JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")).name === name) return dir;
      } catch {
        // malformed package.json above the entry point — keep walking up
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Recursively sum file sizes under `dir`. Skips symlinks to avoid cycles. */
function dirSize(dir) {
  let total = 0;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      total += dirSize(full);
    } else if (entry.isFile()) {
      total += fs.statSync(full).size;
    }
  }
  return total;
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

const { dependencies } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const rows = Object.keys(dependencies)
  .map((name) => {
    const dir = resolvePackageDir(name);
    return { name, size: dir ? dirSize(dir) : 0, installed: dir !== null };
  })
  .sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));

console.log(`${formatBytes(rows.reduce((sum, r) => sum + r.size, 0))} across ${rows.length} declared dependencies\n`);
for (const r of rows) console.log(`${(r.installed ? formatBytes(r.size) : "not installed").padStart(13)}  ${r.name}`);
