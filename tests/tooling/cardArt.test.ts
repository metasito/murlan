// tests/tooling/cardArt.test.ts — the committed card art is exactly what scripts/bake-card-art.mjs
// renders (#1418): a missing, stale or orphaned WebP fails here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CardBacks } from "../../lib/tokens.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const committedDir = path.join(repoRoot, "assets", "images", "cards");
const webps = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".webp")).sort();

test("every committed card WebP is byte-identical to a fresh bake, and none is missing", () => {
  const out = mkdtempSync(path.join(tmpdir(), "card-art-"));
  try {
    execFileSync(process.execPath, [path.join(repoRoot, "scripts", "bake-card-art.mjs"), out], { stdio: "pipe" });
    const baked = webps(out);
    const stock = ["stock", "stock_held", "stock_held_out", "stock_held_end"];
    const expected = [
      ...Object.keys(CardBacks).flatMap((id) => [`back_${id}`, `foil_${id}`, `glint_${id}`]),
      ...stock,
      "gloss_spot",
    ].flatMap((name) => ["", "@2x", "@3x"].map((s) => `${name}${s}.webp`)).sort();
    assert.deepEqual(baked, expected);
    assert.deepEqual(webps(committedDir), baked);
    const large = webps(path.join(out, "large"));
    assert.deepEqual(large, [...Object.keys(CardBacks).map((id) => `back_${id}`), ...stock].map((name) => `${name}.webp`).sort());
    assert.deepEqual(webps(path.join(committedDir, "large")), large);
    for (const f of [...baked, ...large.map((name) => path.join("large", name))]) {
      assert.ok(readFileSync(path.join(out, f)).equals(readFileSync(path.join(committedDir, f))), `${f} is stale`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
