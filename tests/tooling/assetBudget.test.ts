// tests/tooling/assetBudget.test.ts — image weight and texture size used to
// grow by whoever exported last: the table's sharp copies alone are most of
// the asset tree, and nothing failed when a texture doubled. Budgets are the
// measured baseline, so growth is a reviewable diff to the budget itself.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkAssetBudgets,
  imageSize,
  measureAssets,
  SCREEN_BUDGETS,
} from "../../scripts/build/asset-budget.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** A minimal WebP (VP8X) header naming `width`x`height`, padded to `bytes`. */
function webp(width: number, height: number, bytes: number): Buffer {
  const buf = Buffer.alloc(Math.max(bytes, 30));
  buf.write("RIFF", 0);
  buf.write("WEBP", 8);
  buf.write("VP8X", 12);
  buf.writeUIntLE(width - 1, 24, 3);
  buf.writeUIntLE(height - 1, 27, 3);
  return buf;
}

function fixture(files: Record<string, Buffer>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "murlan-assets-"));
  for (const [rel, contents] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), contents);
  }
  return dir;
}

describe("per-screen asset budgets", () => {
  test("the committed tree passes at its measured baseline", () => {
    const measured = measureAssets(path.join(ROOT, "assets", "images"));
    assert.deepEqual(checkAssetBudgets(measured), []);
    // The floor: a moved assets dir measuring nothing must not read as green.
    assert.ok(Object.keys(measured).length >= 5, "expected the screen groups");
    assert.ok(measured.table.bytes > 1_000_000, "the table group is the heavy one");
  });

  test("an oversized fixture fails on bytes and on texture size, naming the screen", () => {
    const dir = fixture({ "table/huge.webp": webp(7040, 100, 9000), "home/ok.webp": webp(100, 100, 500) });
    try {
      const budgets = {
        table: { bytes: 1000, maxTexturePx: 3520 },
        home: { bytes: 1000, maxTexturePx: 2532 },
      };
      const problems = checkAssetBudgets(measureAssets(dir), budgets);
      assert.equal(problems.length, 2, problems.join("; "));
      assert.match(problems.join("\n"), /table.*9000.*1000/);
      assert.match(problems.join("\n"), /table.*7040.*3520/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a screen with no budget, and a budget with no screen, both fail", () => {
    const dir = fixture({ "newroom/a.webp": webp(10, 10, 100) });
    try {
      const measured = measureAssets(dir);
      assert.match(checkAssetBudgets(measured, {}).join("\n"), /newroom.*no budget/);
      assert.match(
        checkAssetBudgets({}, { table: { bytes: 1, maxTexturePx: 1 } }).join("\n"),
        /table.*nothing measured/,
      );
      assert.throws(() => measureAssets(path.join(dir, "missing")), /nothing was checked/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("imageSize reads PNG and WebP headers and refuses what it cannot read", () => {
    assert.deepEqual(imageSize(webp(3520, 2816, 30)), { width: 3520, height: 2816 });
    const png = Buffer.alloc(24);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    png.writeUInt32BE(1024, 16);
    png.writeUInt32BE(1024, 20);
    assert.deepEqual(imageSize(png), { width: 1024, height: 1024 });
    assert.equal(imageSize(Buffer.from("not an image at all........")), null);
  });

  test("an unmeasured format fails instead of passing unseen", () => {
    for (const name of ["table/big.avif", "table/big.gif", "table/big.jpg"]) {
      const dir = fixture({ "table/ok.webp": webp(10, 10, 100), [name]: Buffer.alloc(50_000) });
      try {
        assert.throws(() => measureAssets(dir), /not a measured picture format/, name);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  });

  test("a symlink fails instead of passing unseen", (t) => {
    const dir = fixture({ "table/ok.webp": webp(10, 10, 100), "cards/README.md": Buffer.from("docs") });
    try {
      try {
        symlinkSync(path.join(dir, "table/ok.webp"), path.join(dir, "table/link.webp"));
      } catch (error) {
        // Windows lets only an administrator, or a machine in developer mode, make one.
        if ((error as NodeJS.ErrnoException).code === "EPERM") return t.skip("this account may not make a symlink");
        throw error;
      }
      assert.throws(() => measureAssets(dir), /symlink/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test("every budget is a positive ratchet, and no texture is wider than every GPU takes in one piece", () => {
    for (const [screen, budget] of Object.entries(SCREEN_BUDGETS)) {
      assert.ok(budget.bytes > 0 && budget.maxTexturePx > 0, screen);
    }
    const widest = Math.max(...Object.values(SCREEN_BUDGETS).map((b) => b.maxTexturePx));
    assert.ok(widest <= 4096, `${widest}px`);
  });
});

