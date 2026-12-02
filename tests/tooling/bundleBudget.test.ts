// tests/tooling/bundleBudget.test.ts — the web bundle's size ceiling used to be an
// honour system: #95 chose a visual direction on the promise of staying under
// ~1 MB gzipped, and nothing checked it.
//
// A size gate that has never gone red is indistinguishable from one that always
// passes, so both directions are exercised here, and so is the case that makes
// the whole thing worthless: measuring an empty directory and reporting success.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {
  BUDGET_BYTES,
  CANVASKIT_MARK,
  canvasKitCheck,
  DEFERRED_BUDGET_BYTES,
  firstLoadFiles,
  gzippedJsSize,
  report,
  SKIA_VIEW_API_MARK,
  skiaViewApiCheck,
} from "../../scripts/bundle-budget.mjs";

const require = createRequire(import.meta.url);

function tempBundle(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "murlan-bundle-"));
  for (const [name, contents] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), contents);
  }
  return dir;
}

describe("the web bundle's size budget", () => {
  test("fails over budget, and says by how much", () => {
    const { over, message } = report(1_200, 3, 1_000);

    assert.equal(over, true);
    assert.match(message, /over budget/i);
    // The numbers have to be in the message or the failure needs a local rerun.
    assert.match(message, /1\.2 KB/);
    assert.match(message, /1\.0 KB/);
    assert.match(message, /over by:\s+0\.2 KB/);
  });

  test("passes under budget, and says how much room is left", () => {
    const { over, message } = report(800, 3, 1_000);

    assert.equal(over, false);
    assert.match(message, /within budget/i);
    assert.match(message, /headroom:\s+0\.2 KB/);
  });

  test("treats a bundle exactly at budget as within it", () => {
    assert.equal(report(1_000, 1, 1_000).over, false);
  });

  test("measures gzipped bytes, not raw", () => {
    // Wildly compressible, so raw and gzipped cannot be confused for each other.
    const source = "a".repeat(200_000);
    const dir = tempBundle({ "entry-abc.js": source });
    try {
      const { total, files } = gzippedJsSize(dir);

      assert.equal(files, 1);
      assert.equal(total, zlib.gzipSync(Buffer.from(source)).length);
      assert.ok(total < source.length / 10, `expected gzip, got ${total} of ${source.length}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("sums every JS file, and ignores what is not JS", () => {
    const dir = tempBundle({
      "entry-a.js": "x".repeat(50_000),
      "entry-b.js": "y".repeat(50_000),
      "entry-a.js.map": "z".repeat(50_000),
      "index.html": "<!doctype html>",
    });
    try {
      const { files } = gzippedJsSize(dir);
      assert.equal(files, 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // The floor. Everything above still passes if the gate quietly measures
  // nothing at all, which is the shape this check fails in for real: a moved
  // output path, an earlier build step that did not run.
  test("refuses to pass when there is nothing to measure", () => {
    const empty = mkdtempSync(path.join(tmpdir(), "murlan-bundle-empty-"));
    try {
      assert.throws(() => gzippedJsSize(empty), /nothing was checked/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }

    const missing = path.join(tmpdir(), "murlan-bundle-does-not-exist-xyz");
    rmSync(missing, { recursive: true, force: true });
    assert.throws(() => gzippedJsSize(missing), /No web bundle/);
  });

  test("the committed budget leaves room over the size that set it", () => {
    // #95 measured 753 KB. A budget at that number fails on the first honest
    // commit and gets raised reflexively.
    assert.ok(BUDGET_BYTES > 753 * 1024, `budget ${BUDGET_BYTES} is not above 753 KB`);
    assert.ok(BUDGET_BYTES <= 1024 * 1024, `budget ${BUDGET_BYTES} exceeds #95's ~1 MB ceiling`);
    assert.ok(DEFERRED_BUDGET_BYTES > 158 * 1024, `deferred budget ${DEFERRED_BUDGET_BYTES} is not above #1257's 158 KB`);
    assert.ok(DEFERRED_BUDGET_BYTES <= 250_000, `deferred budget ${DEFERRED_BUDGET_BYTES} exceeds #1257's 250 KB ceiling`);
  });
});

describe("CanvasKit stays out of the web first load", () => {
  const html = (...srcs: string[]) =>
    `<!doctype html><script>var x=1</script>${srcs.map((s) => `<script src="/_expo/static/js/web/${s}" defer></script>`).join("")}`;

  test("the first load is the scripts index.html names, and nothing else", () => {
    const dir = tempBundle({ "index.html": html("entry-a.js", "__common-b.js") });
    try {
      assert.deepEqual([...firstLoadFiles(dir)], ["entry-a.js", "__common-b.js"]);
      writeFileSync(path.join(dir, "index.html"), "<!doctype html><script>var x=1</script>");
      assert.throws(() => firstLoadFiles(dir), /nothing was checked/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("fails when a first-load file carries it, passes when only a lazy chunk does", () => {
    const dir = tempBundle({ "entry-a.js": `x("${CANVASKIT_MARK}")`, "felt-b.js": "y()" });
    try {
      const early = canvasKitCheck(dir, new Set(["entry-a.js"]));
      assert.equal(early.ok, false);
      assert.match(early.message, /first load.*entry-a\.js/);
      assert.equal(canvasKitCheck(dir, new Set(["felt-b.js"])).ok, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("fails when no file carries it, so a renamed loader cannot pass by vanishing", () => {
    const dir = tempBundle({ "entry-a.js": "x()", "felt-b.js": "y()" });
    try {
      assert.equal(canvasKitCheck(dir, new Set(["entry-a.js"])).ok, false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the mark is a string canvaskit-wasm's loader really carries", () => {
    const loader = require.resolve("canvaskit-wasm/bin/full/canvaskit.js");
    assert.ok(readFileSync(loader, "utf8").includes(CANVASKIT_MARK));
  });
});

describe("the SkiaViewApi side effect", () => {
  const assigned = 'var n=1;e.SkiaViewApi={views:{},deferedPictures:{},unregisteredViews:new Set,deferedOnSize:{},web:!0};';

  test("passes when a bundle file assigns it", () => {
    const dir = tempBundle({ "a.js": "var x=1;", "b.js": assigned });
    try {
      assert.equal(skiaViewApiCheck(dir).ok, true);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("fails when tree shaking dropped it, naming feltSkiaBoundary.tsx", () => {
    const dir = tempBundle({ "a.js": "var x=1;e.SkiaViewApi.views;" });
    try {
      const { ok, message } = skiaViewApiCheck(dir);
      assert.equal(ok, false);
      assert.match(message, /feltSkiaBoundary\.tsx/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("passes on whitespace the minifier did not strip", () => {
    const dir = tempBundle({ "a.js": "e.SkiaViewApi = { views : { } , deferedPictures:{}" });
    try {
      assert.equal(skiaViewApiCheck(dir).ok, true);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("says when the regex itself may be stale", () => {
    const dir = tempBundle({ "a.js": "var x=1;" });
    try {
      assert.match(skiaViewApiCheck(dir).message, /SKIA_VIEW_API_MARK no longer matches NativeSkiaModule\.web in @shopify\/react-native-skia; update the regex/);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("still matches the assignment in the installed NativeSkiaModule.web", () => {
    const source = readFileSync(require.resolve("@shopify/react-native-skia/lib/module/specs/NativeSkiaModule.web.js"), "utf8");
    assert.match(source, SKIA_VIEW_API_MARK);
  });
});
