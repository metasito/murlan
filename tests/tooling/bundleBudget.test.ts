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
  CATALOG_MARKS,
  canvasKitCheck,
  catalogCheck,
  DEFERRED_BUDGET_BYTES,
  firstLoadFiles,
  gzippedJsSize,
  oldSafariCheck,
  report,
} from "../../scripts/build/bundle-budget.mjs";
import { catalogs } from "../../shared/i18n.ts";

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

  test("warns when the headroom left is under two percent of the budget", () => {
    const tight = report(990, 3, 1_000);
    assert.equal(tight.over, false);
    assert.match(tight.message, /headroom is under 2%/);
    assert.doesNotMatch(report(800, 3, 1_000).message, /headroom is under 2%/);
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
    assert.ok(DEFERRED_BUDGET_BYTES > 393 * 1024, `deferred budget ${DEFERRED_BUDGET_BYTES} is not above #2371's 393 KB`);
    assert.ok(DEFERRED_BUDGET_BYTES <= 470_000, `deferred budget ${DEFERRED_BUDGET_BYTES} exceeds the owner's ceiling of 2026-12-28`);
  });
});

describe("the first load carries English alone", () => {
  const check = (files: Record<string, string>) => {
    const dir = tempBundle(files);
    try {
      return catalogCheck(dir, new Set(["entry-a.js"]));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const { it: italian, sq: albanian } = CATALOG_MARKS;

  test("fails when a language is in it, or in no file at all, and passes when both wait outside", () => {
    assert.equal(check({ "entry-a.js": "x()", "it-b.js": italian, "sq-c.js": albanian }).ok, true);
    assert.match(check({ "entry-a.js": italian, "it-b.js": italian, "sq-c.js": albanian }).message, /carries it in entry-a\.js/);
    assert.match(check({ "entry-a.js": "x()", "it-b.js": italian }).message, /no file carries sq/);
  });

  test("each mark is a sentence of its own catalogue and of no other", () => {
    const carrying = (mark: string) => Object.entries(catalogs).filter(([, words]) => Object.values(words).includes(mark)).map(([locale]) => locale);
    assert.deepEqual(carrying(italian), ["it"]);
    assert.deepEqual(carrying(albanian), ["sq"]);
  });
});

describe("CanvasKit stays out of the web bundle", () => {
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

  test("fails when any file carries it, a lazy chunk too, and passes when none does", () => {
    const dir = tempBundle({ "entry-a.js": "x()", "felt-b.js": `y("${CANVASKIT_MARK}")` });
    try {
      const { ok, message } = canvasKitCheck(dir);
      assert.equal(ok, false);
      assert.match(message, /felt-b\.js/);
      writeFileSync(path.join(dir, "felt-b.js"), "y()");
      assert.equal(canvasKitCheck(dir).ok, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the mark is a string canvaskit-wasm's loader really carries", () => {
    const loader = require.resolve("canvaskit-wasm/bin/full/canvaskit.js");
    assert.ok(readFileSync(loader, "utf8").includes(CANVASKIT_MARK));
  });
});

describe("the web bundle parses on Safari 15", () => {
  const cases: [string, string, boolean][] = [
    ["a lookbehind", "s.split(/(?<=\\.) /)", false],
    ["a negative lookbehind", "/(?<!x)y/.test(s)", false],
    ["a static block", "class A{static{A.x=1}}", false],
    ["a named group, a lookahead and a static field", "/(?<n>x)(?=y)/;class A{static x={}}", true],
  ];
  for (const [name, code, ok] of cases) {
    test(`${ok ? "passes" : "refuses"} ${name}`, () => {
      const dir = tempBundle({ "entry-a.js": "x()", "lazy-b.js": code });
      try {
        const verdict = oldSafariCheck(dir);
        assert.equal(verdict.ok, ok);
        if (!ok) assert.match(verdict.message, /lazy-b\.js/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});
