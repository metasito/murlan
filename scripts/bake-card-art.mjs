// Bakes the card backs, their foil masks and glints and the face's plastic stock into assets/images/cards/.
//
//   node scripts/bake-card-art.mjs [outDir]
//
// CanvasKit's wasm raster and WebP encoder are the same bytes on
// every OS, which tests/tooling/cardArt.test.ts relies on; a browser canvas is not.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CardBacks, CardFaceGradient, CardGloss, TableLook } from "../lib/tokens.ts";
import { SPOT_STOPS } from "../components/table/glossStops.ts";
import { foilGlintColor } from "../components/table/cardGloss.ts";
import { BAKED, CARD_BACK_H, CARD_BACK_W, CARD_H, CARD_W } from "../components/cardFaceModel.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.resolve(process.argv[2] ?? path.join(repoRoot, "assets", "images", "cards"));

// @1x covers a card drawn at up to twice the table's base scale.
const BASE_SCALE = BAKED.table;
const DENSITIES = [["", 1], ["@2x", 2], ["@3x", 3]];
const QUALITY = 90;
const GRAIN = 4;

const skiaRequire = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
const CanvasKitInit = skiaRequire("canvaskit-wasm/bin/full/canvaskit.js");
const CK = await CanvasKitInit({ locateFile: (f) => skiaRequire.resolve(`canvaskit-wasm/bin/full/${f}`) });

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const color = ([r, g, b], a = 1) => CK.Color(r, g, b, a);

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

const hatPicture = (file) => CK.MakeImageFromEncoded(readFileSync(path.join(repoRoot, "scripts", "art", file)));
const HAT = hatPicture("back_hat.webp");
const LARGE_HAT = hatPicture("back_hat_large.webp");

/** A back's colour as the lamp over the table shows it: its own hue, clearer and stronger, so it stands off a cloth of its own colour. */
const LIT = { saturation: 1.95, lightness: 1.7 };
function litColor(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  const [mid, chroma] = [(hi + lo) / 2, hi - lo];
  const saturation = Math.min(0.62, (chroma / (1 - Math.abs(2 * mid - 1))) * LIT.saturation);
  const lightness = mid * LIT.lightness;
  const spread = (saturation * (1 - Math.abs(2 * lightness - 1))) / 2;
  return [r, g, b].map((v) => Math.round(255 * (lightness + ((v - mid) / (chroma / 2)) * spread)));
}

/** In shares of the back's width: the ivory edge round the field, the line inside it, the corners of both, and the hat. */
const BACK = { edge: 0.041, corner: 0.049, line: 0.103, lineW: 0.011, hat: 0.675, light: 0.42 };

const roundedIn = (inset, ww, hh) => CK.RRectXY(CK.XYWHRect(inset * ww, inset * ww, ww - 2 * inset * ww, hh - 2 * inset * ww), BACK.corner * ww, BACK.corner * ww);
const line = (canvas, ink, ww, hh) => canvas.drawRRect(roundedIn(BACK.line, ww, hh), paint("stroke", ink, BACK.lineW * ww));

function drawBack(spec, hat = HAT) {
  return (canvas, ww, hh) => {
    canvas.drawRect(CK.XYWHRect(0, 0, ww, hh), paint("fill", color(rgb(TableLook.ivory))));
    const field = new CK.Paint();
    field.setAntiAlias(true);
    field.setShader(CK.Shader.MakeRadialGradient([ww / 2, hh * BACK.light], ww * 0.8, spec.field.map((c) => color(litColor(c))), [0, 1], CK.TileMode.Clamp));
    canvas.drawRRect(roundedIn(BACK.edge, ww, hh), field);
    line(canvas, color(rgb(spec.ink)), ww, hh);
    const w = BACK.hat * ww;
    const h = (w * hat.height()) / hat.width();
    canvas.drawImageRectOptions(hat, CK.XYWHRect(0, 0, hat.width(), hat.height()), CK.XYWHRect((ww - w) / 2, (hh - h) / 2, w, h), CK.FilterMode.Linear, CK.MipmapMode.Linear, null);
  };
}

// ─── The viewer's own cards, their thickness in the picture ───────────────────

const PAPER_SIDE = "#A39B90";

/** The viewer's own stock, in shares of its width: the side it shows, the lit rim round its face and its corner. */
const HELD_STOCK = { side: 0.009, rim: 0.014, corner: 0.09 };
/** How much of the light a card has lost on its way out to the end of a full hand. A baked step each: a filter per card is a layer per card on a phone. */
const HELD_LOST = { stock_held: 0, stock_held_out: 0.015, stock_held_end: 0.03 };
const drawHeldStock = (lost) => (canvas, w, h) => {
  const [side, rim, corner] = [HELD_STOCK.side * w, HELD_STOCK.rim * w, HELD_STOCK.corner * w];
  const sheet = (inset, right, round) => CK.RRectXY(CK.XYWHRect(inset, inset, w - right - inset, 2 * h), round, round);
  canvas.drawRRect(sheet(0, 0, corner), paint("fill", color(rgb(PAPER_SIDE))));
  canvas.drawRRect(sheet(0, side, corner), paint("fill", color(rgb("#FFFFFF"))));
  canvas.save();
  canvas.clipRRect(sheet(rim, side, corner - rim), CK.ClipOp.Intersect, true);
  drawStock(canvas, w, h);
  canvas.restore();
  if (lost > 0) canvas.drawRRect(sheet(0, 0, corner), paint("fill", color([0, 0, 0], lost)));
};

const drawFoil = (canvas, ww, hh) => line(canvas, color([255, 255, 255]), ww, hh);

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

// A back's foil glint as native draws it (`FoilGlint`): the glint colour screened over the back's own pixels, through its foil.
// Drawn plainly at an opacity, it is exactly that screen at that alpha, with no mask view or blend at draw time.
function glint(spec) {
  return (w, h) => {
    const back = pixels(w, h, drawBack(spec), 0);
    const foil = pixels(w, h, drawFoil, 0);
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

/** A hand's card runs on past the screen's edge (`HandRow.tail`), by about this much of its face. */
const HELD_LENGTH = 1.2;

const drawn = (draw, grain) => (w, h) => render(w, h, draw, grain);

const jobs = [
  ...Object.entries(CardBacks).flatMap(([id, spec]) => [
    [`back_${id}`, CARD_BACK_W(BASE_SCALE), CARD_BACK_H(BASE_SCALE), drawn(drawBack(spec), 0)],
    [`foil_${id}`, CARD_BACK_W(BASE_SCALE), CARD_BACK_H(BASE_SCALE), drawn(drawFoil, 0)],
    [`glint_${id}`, CARD_BACK_W(BASE_SCALE), CARD_BACK_H(BASE_SCALE), glint(spec)],
  ]),
  ["stock", CARD_W(BASE_SCALE), CARD_H(BASE_SCALE), drawn(drawStock, GRAIN)],
  ...Object.entries(HELD_LOST).map(([name, lost]) => [name, CARD_W(BASE_SCALE), CARD_H(BASE_SCALE) * HELD_LENGTH, drawn(drawHeldStock(lost), GRAIN)]),
  ["gloss_spot", 2 * CardGloss.spot.radius * BASE_SCALE, 2 * CardGloss.spot.radius * BASE_SCALE, drawn(drawGlossSpot, 0)],
];

mkdirSync(outDir, { recursive: true });
for (const [name, w, h, produce] of jobs) {
  for (const [suffix, density] of DENSITIES) {
    writeFileSync(path.join(outDir, `${name}${suffix}.webp`), produce(w * density, h * density));
  }
}

/** The same for a card drawn past the table's own size, each in a single density. */
mkdirSync(path.join(outDir, "large"), { recursive: true });
const large = (name, w, h, draw, grain) => writeFileSync(path.join(outDir, "large", `${name}.webp`), render(w, h, draw, grain));
for (const [id, spec] of Object.entries(CardBacks)) large(`back_${id}`, CARD_BACK_W(BAKED.largeBack), CARD_BACK_H(BAKED.largeBack), drawBack(spec, LARGE_HAT), 0);
const [stockW, stockH] = [CARD_W(BAKED.largeStock), CARD_H(BAKED.largeStock)];
large("stock", stockW, stockH, drawStock, GRAIN);
for (const [name, lost] of Object.entries(HELD_LOST)) large(name, stockW, stockH * HELD_LENGTH, drawHeldStock(lost), GRAIN);
