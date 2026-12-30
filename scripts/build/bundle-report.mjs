#!/usr/bin/env node
// Reports installed sizes of production dependencies under node_modules/,
// sorted largest-first.
//
// Sizes here are raw bytes, and this reports sources rather than output: the
// built web bundle's gzipped ceiling is enforced separately, and in CI, by
// scripts/build/bundle-budget.mjs.
//
// Plain Node, no dependencies. Run with: node scripts/build/bundle-report.mjs
// Pipe to docs/engineering/BUNDLE.md to refresh the committed snapshot:
//   node scripts/build/bundle-report.mjs > docs/engineering/BUNDLE.md

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isInvokedDirectly } from "../lib/entry.mjs";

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

/** Sort largest-first, tie-broken by ascending name so output is deterministic. */
function sortLargestFirst(items, nameKey) {
  return [...items].sort((a, b) => {
    if (b.size !== a.size) return b.size - a.size;
    return a[nameKey] < b[nameKey] ? -1 : a[nameKey] > b[nameKey] ? 1 : 0;
  });
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function buildDependencyReport() {
  const pkgPath = path.join(ROOT, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const deps = Object.keys(pkg.dependencies || {});
  const rows = deps.map((name) => {
    const dir = resolvePackageDir(name);
    return { name, size: dir ? dirSize(dir) : 0, installed: dir !== null };
  });
  const sorted = sortLargestFirst(rows, "name");
  const total = rows.reduce((sum, r) => sum + r.size, 0);
  return { total, rows: sorted };
}

function renderMarkdown(deps,generated = new Date().toISOString().slice(0, 10)) {
  const lines = [];
  lines.push("# Bundle size report");
  lines.push("");
  lines.push(`Generated: ${generated}`);
  lines.push("");
  lines.push(
    "Regenerate with `node scripts/build/bundle-report.mjs > docs/engineering/BUNDLE.md` " +
      "after adding/removing dependencies."
  );
  lines.push("");
  lines.push("## Production dependencies (installed size in `node_modules/`)");
  lines.push("");
  lines.push(
    `Total: **${formatBytes(deps.total)}** across ${deps.rows.length} declared dependencies.`
  );
  lines.push("");
  lines.push("| Package | Installed size |");
  lines.push("|---|---|");
  for (const r of deps.rows) {
    const label = r.installed ? formatBytes(r.size) : "not installed";
    lines.push(`| ${r.name} | ${label} |`);
  }
  lines.push("");
  lines.push("## Notes");
  lines.push("");
  lines.push(
    "- `node_modules/` installed size is not the same as what Metro ships to the " +
      "device, but Metro does not tree-shake assets. A module that is reached at " +
      "all contributes every asset it requires, so the root module of " +
      "`@expo/vector-icons` (one `.ttf` per icon family) ships the whole " +
      "package. It is therefore imported by subpath — " +
      "`@expo/vector-icons/Ionicons` — which `tests/tooling/assetBarrels.test.ts` " +
      "pins. The app's own faces are not a package at all: the " +
      "`SpecialGothic_*.ttf` files under `assets/fonts/` are required one by one " +
      "(`lib/device/fonts.ts`), no `@expo-google-fonts/*` package is imported — " +
      "one would load a second family — and the same test pins the faces loaded " +
      "to exactly the faces styles name."
  );
  lines.push(
    "- `assets/fonts/SpecialGothic.variable.ttf` and its licence are bake inputs, " +
      "not shipped media: `app.json`'s asset bundle patterns name only the built " +
      "`SpecialGothic_*.ttf` faces and `*.subset.ttf`, so the source font " +
      "does not reach a device. `tests/tooling/repoLayout.test.ts` pins that."
  );
  lines.push(
    "- `assets/images/icon.png` is the largest image: the App Store marketing icon " +
      "is pinned at 1024 px. `assets/images/splash-icon.png` is 512 px, because " +
      "`expo-splash-screen` draws it at a fixed 100 pt; " +
      "`tests/tooling/splashIconSize.test.ts` holds it there (issue #31)."
  );
  lines.push(
    "- The web first load is the scripts `dist/index.html` names; everything else " +
      "Metro splits out is fetched on demand. No web file imports " +
      "`@shopify/react-native-skia`: the table's effects are a 2D canvas there " +
      "(`components/table/particleLayer.web.tsx`). " +
      "What nothing on a page draws is answered with a stand-in by `metro.config.js`: expo-router's tabs, " +
      "and react-native-web's lists, touchables and `Animated`; `tests/tooling/webBundleStubs.test.ts` says " +
      "when one of them is wanted again. " +
      "`npm run bundle:budget` holds the first load and the deferred JS to budgets of " +
      "their own and fails if CanvasKit reaches the first load."
  );
  lines.push("");
  return lines.join("\n");
}

export function renderBundleDoc(generated) {
  return renderMarkdown(buildDependencyReport(), generated);
}

if (isInvokedDirectly(process.argv[1], import.meta.url)) {
  process.stdout.write(renderBundleDoc());
}
