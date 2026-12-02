// Bakes the card backs, their foil masks and glints and the face's plastic stock into assets/images/cards/.
//
//   node scripts/bake-card-art.mjs [outDir]
//
// The drawing is the-lantern-table mockup's `backURL`, plus felt-and-card-materials' grain and foil
// (origin/research/lantern-assets). CanvasKit's wasm raster and WebP encoder are the same bytes on
// every OS, which tests/tooling/cardArt.test.ts relies on; a browser canvas is not.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CardBacks, CardFaceGradient, CardGloss } from "../lib/tokens.ts";
import { SPOT_STOPS } from "../components/table/glossStops.ts";
import { foilGlintColor } from "../components/table/cardGloss.ts";
import { CARD_BACK_H, CARD_BACK_W, CARD_H, CARD_W } from "../components/cardFaceModel.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.resolve(process.argv[2] ?? path.join(repoRoot, "assets", "images", "cards"));

// @1x covers a card drawn at up to twice the table's base scale.
const BASE_SCALE = 2;
const DENSITIES = [["", 1], ["@2x", 2], ["@3x", 3]];
const QUALITY = 90;
const GRAIN = 4;

const skiaRequire = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
const CanvasKitInit = skiaRequire("canvaskit-wasm/bin/full/canvaskit.js");
const CK = await CanvasKitInit({ locateFile: (f) => skiaRequire.resolve(`canvaskit-wasm/bin/full/${f}`) });

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const shade = (hex, k) => rgb(hex).map((v) => Math.min(255, Math.round(v * (1 - k))));
const color = ([r, g, b], a = 1) => CK.Color(r, g, b, a);
const f = (n) => n.toFixed(1);

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function starPath(cx, cy, r, n) {
  const ri = r * (n <= 4 ? 0.36 : 0.46);
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const q = i % 2 ? ri : r;
    pts.push(`${f(cx + Math.cos(a) * q)} ${f(cy + Math.sin(a) * q)}`);
  }
  return `M${pts.join("L")}Z`;
}

function paint(style, rgba, width = 0) {
  const p = new CK.Paint();
  p.setAntiAlias(true);
  p.setStyle(style === "stroke" ? CK.PaintStyle.Stroke : CK.PaintStyle.Fill);
  p.setColor(rgba);
  if (width) p.setStrokeWidth(width);
  return p;
}

const UNPREMUL = (w, h) => ({ width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB });

function encode(w, h, px) {
  const image = CK.MakeImage(UNPREMUL(w, h), px, w * 4);
  const bytes = image.encodeToBytes(CK.ImageFormat.WEBP, QUALITY);
  image.delete();
  return bytes;
}

function snapshot(w, h, draw) {
  const surface = CK.MakeSurface(w, h);
  const canvas = surface.getCanvas();
  canvas.clear(CK.TRANSPARENT);
  draw(canvas, w, h);
  const snap = surface.makeImageSnapshot();
  surface.delete();
  return snap;
}

function pixels(w, h, draw, grain) {
  const snap = snapshot(w, h, draw);
  const px = snap.readPixels(0, 0, UNPREMUL(w, h));
  snap.delete();
  const next = mulberry32(3);
  for (let i = 0; grain && i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const v = (next() - 0.5) * grain;
    for (let c = 0; c < 3; c++) px[i + c] = Math.max(0, Math.min(255, Math.round(px[i + c] + v)));
  }
  return px;
}

function render(w, h, draw, grain) {
  if (grain) return encode(w, h, pixels(w, h, draw, grain));
  const snap = snapshot(w, h, draw);
  const bytes = snap.encodeToBytes(CK.ImageFormat.WEBP, QUALITY);
  snap.delete();
  return bytes;
}

function backGeometry(spec, ww, hh) {
  const m = ww * 0.12;
  const iw = ww - 2 * m;
  const ih = hh - 2 * m;
  const st = ih / spec.lattice;
  let lattice = "";
  for (let k = -ih; k < iw + ih; k += st) {
    const x = m + k;
    lattice += `M${f(x)} ${f(m)}L${f(x - ih)} ${f(m + ih)}M${f(x - ih)} ${f(m)}L${f(x)} ${f(m + ih)}`;
  }
  return {
    lw: ww * 0.018,
    frame: CK.RRectXY(CK.XYWHRect(m, m, iw, ih), ww * 0.05, ww * 0.05),
    lattice: CK.Path.MakeFromSVGString(lattice),
    star: CK.Path.MakeFromSVGString(starPath(ww / 2, hh / 2, ww * 0.19, spec.starPoints)),
    disc: [ww / 2, hh / 2, ww * 0.19 * 1.15],
  };
}

function drawBack(spec) {
  return (canvas, ww, hh) => {
    const g = backGeometry(spec, ww, hh);
    const field = new CK.Paint();
    field.setShader(CK.Shader.MakeRadialGradient(
      [ww / 2, hh / 2], Math.hypot(ww, hh) / 2, spec.field.map((c) => color(rgb(c))), [0, 0.25, 0.5, 0.75, 1], CK.TileMode.Clamp,
    ));
    canvas.drawRect(CK.XYWHRect(0, 0, ww, hh), field);
    canvas.save();
    canvas.clipRRect(g.frame, CK.ClipOp.Intersect, true);
    if (spec.emboss) {
      for (const [d, ink] of [[0.6, color([0, 0, 0], 0.6)], [-0.6, color([255, 236, 210], 0.16)]]) {
        canvas.save();
        canvas.translate(g.lw * d, g.lw * d);
        canvas.drawPath(g.lattice, paint("stroke", ink, g.lw));
        canvas.restore();
      }
    } else {
      canvas.drawPath(g.lattice, paint("stroke", color(shade(spec.ink, 0.3)), g.lw));
    }
    canvas.restore();
    const edge = spec.emboss ? color([0, 0, 0], 0.55) : color(shade(spec.ink, 0.3));
    canvas.drawRRect(g.frame, paint("stroke", edge, g.lw * 1.3));
    canvas.drawCircle(...g.disc, paint("fill", color(rgb(spec.field[4]))));
    canvas.drawPath(g.star, paint("fill", color(shade(spec.ink, 0.12))));
  };
}

function drawFoil(spec) {
  return (canvas, ww, hh) => {
    const g = backGeometry(spec, ww, hh);
    const white = color([255, 255, 255]);
    if (!spec.emboss) {
      canvas.save();
      canvas.clipRRect(g.frame, CK.ClipOp.Intersect, true);
      canvas.drawPath(g.lattice, paint("stroke", white, g.lw));
      canvas.restore();
      canvas.drawRRect(g.frame, paint("stroke", white, g.lw * 1.3));
    }
    canvas.drawPath(g.star, paint("fill", white));
  };
}

function drawStock(canvas, w, h) {
  const p = new CK.Paint();
  p.setShader(CK.Shader.MakeLinearGradient(
    [0.1 * w, 0], [0.9 * w, h], CardFaceGradient.map((c) => color(rgb(c))), [0, 0.55, 1], CK.TileMode.Clamp,
  ));
  canvas.drawRect(CK.XYWHRect(0, 0, w, h), p);
}

// At full alpha: the overlay's opacity carries the mockup's `.3·L`, so the mid stop is `.1 / .3` of it.
function drawGlossSpot(canvas, w) {
  const p = new CK.Paint();
  p.setShader(CK.Shader.MakeRadialGradient(
    [w / 2, w / 2], w / 2,
    SPOT_STOPS.map((s) => color(rgb(s.color), s.alpha)),
    SPOT_STOPS.map((s) => s.at), CK.TileMode.Clamp, undefined, 1,
  ));
  canvas.drawRect(CK.XYWHRect(0, 0, w, w), p);
}

// A back's foil glint as native draws it (`FoilGlint`, `FanGlossSlot`): the glint colour screened over the back's own pixels, through its foil.
// Drawn plainly at an opacity, it is exactly that screen at that alpha, with no mask view or blend at draw time.
function glint(spec) {
  return (w, h) => {
    const back = pixels(w, h, drawBack(spec), GRAIN);
    const foil = pixels(w, h, drawFoil(spec), 0);
    const tint = rgb(foilGlintColor(spec.ink));
    const out = new Uint8Array(back.length);
    for (let i = 0; i < out.length; i += 4) {
      if (!foil[i + 3]) continue;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(255 - ((255 - tint[c]) * (255 - back[i + c])) / 255);
      out[i + 3] = foil[i + 3];
    }
    return encode(w, h, out);
  };
}

const drawn = (draw, grain) => (w, h) => render(w, h, draw, grain);

const jobs = [
  ...Object.entries(CardBacks).flatMap(([id, spec]) => [
    [`back_${id}`, CARD_BACK_W(BASE_SCALE), CARD_BACK_H(BASE_SCALE), drawn(drawBack(spec), GRAIN)],
    [`foil_${id}`, CARD_BACK_W(BASE_SCALE), CARD_BACK_H(BASE_SCALE), drawn(drawFoil(spec), 0)],
    [`glint_${id}`, CARD_BACK_W(BASE_SCALE), CARD_BACK_H(BASE_SCALE), glint(spec)],
  ]),
  ["stock", CARD_W(BASE_SCALE), CARD_H(BASE_SCALE), drawn(drawStock, GRAIN)],
  ["gloss_spot", 2 * CardGloss.spot.radius * BASE_SCALE, 2 * CardGloss.spot.radius * BASE_SCALE, drawn(drawGlossSpot, 0)],
];

mkdirSync(outDir, { recursive: true });
for (const [name, w, h, produce] of jobs) {
  for (const [suffix, density] of DENSITIES) {
    writeFileSync(path.join(outDir, `${name}${suffix}.webp`), produce(w * density, h * density));
  }
}
