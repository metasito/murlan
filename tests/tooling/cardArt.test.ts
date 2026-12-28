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
import { contrastRatio, type Rgb } from "../../lib/contrast.ts";
import { BAKED, INDEX_W } from "../../components/cardFaceModel.ts";
import { cornerCell, GLINT_AT, GLINT_CARDS, GLINT_SHEET } from "../../components/table/glintSheet.ts";
import { CK } from "../../scripts/art/cards/lacquer.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const committedDir = path.join(repoRoot, "assets", "images", "cards");
const webps = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".webp")).sort();

test("every committed card WebP is byte-identical to a fresh bake, and none is missing", () => {
  const out = mkdtempSync(path.join(tmpdir(), "card-art-"));
  try {
    execFileSync(process.execPath, [path.join(repoRoot, "scripts", "bake-card-art.mjs"), out], { stdio: "pipe" });
    const backs = Object.keys(CardBacks).map((id) => `back_${id}`);
    const baked = webps(out);
    assert.deepEqual(baked, [...backs.flatMap((name) => ["", "@2x", "@3x"].map((s) => `${name}${s}.webp`)), "glint_corners.webp", "glint_edge.webp"].sort());
    const large = webps(path.join(out, "large"));
    assert.deepEqual(large, backs.map((name) => `${name}.webp`).sort());
    const faces = webps(path.join(out, "faces"));
    assert.equal(faces.length, 80, "the 54 cards, and the four-colour deck's own clubs and diamonds");
    for (const [folder, files] of [["", baked], ["large", large], ["faces", faces]] as const) assert.deepEqual(webps(path.join(committedDir, folder)), files);
    for (const f of [...baked, ...large.map((name) => path.join("large", name)), ...faces.map((name) => path.join("faces", name))]) {
      assert.ok(readFileSync(path.join(out, f)).equals(readFileSync(path.join(committedDir, f))), `${f} is stale`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

const pixelsOf = (file: string) => {
  const image = CK.MakeImageFromEncoded(readFileSync(file))!;
  const [w, h] = [image.width(), image.height()];
  return { w, h, px: image.readPixels(0, 0, { width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB })! };
};

test("a light on a face is an edge along its ink: most of the index keeps its own colour, and the paper under it all of its white", () => {
  const sheet = pixelsOf(path.join(committedDir, "glint_corners.webp"));
  assert.deepEqual([sheet.w, sheet.h, GLINT_CARDS.length], [GLINT_SHEET.corner.w, GLINT_SHEET.corner.h, 52]);
  const named: Record<string, string> = { J: "jack", Q: "queen", K: "king", A: "ace" };
  const { corner } = GLINT_AT;
  for (const card of GLINT_CARDS) {
    const [rank, suit] = card.split("_");
    const face = pixelsOf(path.join(committedDir, "faces", `${named[rank] ?? rank}_of_${suit}.webp`));
    for (const side of ["left", "right"] as const) {
      const cell = cornerCell(card, side)!;
      let [ink, lit, stained] = [0, 0, 0];
      for (let y = 0; y < corner.h; y++)
        for (let x = 2; x < corner.w; x++) {
          const k = face.w / BAKED.glint;
          const green = face.px[4 * (Math.round((y + corner.y) * k) * face.w + Math.round(x * k)) + 1];
          const light = sheet.px[4 * ((cell.y + y) * sheet.w + cell.x + x) + 3] / 255;
          if (green < 110) ink++;
          if (green < 110 && light > 0.35) lit++;
          if (green > 235 && light > 0.35) stained++;
        }
      assert.ok(ink > 200 && lit / ink > 0.01 && lit / ink < 0.3, `${card} ${side}: ${((100 * lit) / ink).toFixed(1)} % of its ink is lit`);
      assert.ok(stained < 0.03 * ink, `${card} ${side}: ${stained} pixels of its paper are lit`);
    }
  }
});

test("the rank and suit of every baked face, gloss and all, stand at least 4.5:1 off its paper", () => {
  const dir = path.join(committedDir, "faces");
  for (const file of webps(dir)) {
    const image = CK.MakeImageFromEncoded(readFileSync(path.join(dir, file)))!;
    const [w, h] = [Math.floor(image.width() * INDEX_W), Math.floor(image.height() / 2)];
    const px = image.readPixels(0, 0, { width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB })!;
    const colours = Array.from({ length: w * h }, (_, i): Rgb => [px[4 * i], px[4 * i + 1], px[4 * i + 2]]);
    const paper = colours[0];
    const ink = colours.map((c) => contrastRatio(c, paper)).filter((ratio) => ratio > 2).sort((a, b) => a - b);
    assert.ok(ink.length > 0.1 * colours.length, `${file}: hardly any ink`);
    assert.ok(ink[Math.floor(ink.length / 4)] >= 4.5, `${file}: a quarter of its ink is under ${ink[Math.floor(ink.length / 4)].toFixed(2)}:1`);
  }
});
