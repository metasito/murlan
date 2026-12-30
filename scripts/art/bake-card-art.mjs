// Bakes the cards' backs and faces into assets/images/cards/.
//
//   node scripts/art/bake-card-art.mjs [outDir]
//
// CanvasKit's wasm raster and WebP encoder are the same bytes on
// every OS, which tests/tooling/cardArt.test.ts relies on; a browser canvas is not.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CardBacks, CardFaceGradient, Colors } from "../../lib/tokens.ts";
import { BAKED, CARD_BACK_H, CARD_BACK_W, cardRadius, pictureRect } from "../../components/cardFaceModel.ts";
import { cutEdge, inlaid, lampAt } from "./cards/inlay.mjs";
import { CK, cellOf, drawSheet, FACE_H, FACE_W, marksOf, RANKS, SHEET, SUITS } from "./cards/lacquer.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const outDir = path.resolve(process.argv[2] ?? path.join(repoRoot, "assets", "images", "cards"));

// @1x covers a card drawn at up to twice the table's base scale.
const BASE_SCALE = BAKED.table;
const DENSITIES = [["", 1], ["@2x", 2], ["@3x", 3]];
const QUALITY = 78;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const color = ([r, g, b], a = 1) => CK.Color(r, g, b, a);

function paint(style, rgba, width = 0) {
  const p = new CK.Paint();
  p.setAntiAlias(true);
  p.setStyle(style === "stroke" ? CK.PaintStyle.Stroke : CK.PaintStyle.Fill);
  p.setColor(rgba);
  if (width) p.setStrokeWidth(width);
  return p;
}

const UNPREMUL = (w, h) => ({ width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB });

function encode(w, h, px, quality) {
  const image = CK.MakeImage(UNPREMUL(w, h), px, w * 4);
  const bytes = image.encodeToBytes(CK.ImageFormat.WEBP, quality);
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

function render(w, h, draw) {
  const snap = snapshot(w, h, draw);
  const bytes = snap.encodeToBytes(CK.ImageFormat.WEBP, QUALITY);
  snap.delete();
  return bytes;
}

const drawing = (...at) => CK.MakeImageFromEncoded(readFileSync(path.join(repoRoot, "scripts", "art", ...at)));
const HAT = drawing("back_hat.webp");
const LARGE_HAT = drawing("back_hat_large.webp");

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

/** In shares of the back's width: the white edge round the field, the line inside it, the corners of both, and the hat. */
const BACK = { edge: 0.041, corner: 0.057, line: 0.103, lineW: 0.011, hat: 0.675, light: 0.42 };

const roundedIn = (inset, ww, hh) => CK.RRectXY(CK.XYWHRect(inset * ww, inset * ww, ww - 2 * inset * ww, hh - 2 * inset * ww), BACK.corner * ww, BACK.corner * ww);
const line = (canvas, ink, ww, hh) => canvas.drawRRect(roundedIn(BACK.line, ww, hh), paint("stroke", ink, BACK.lineW * ww));

function drawBack(spec, hat = HAT) {
  return (canvas, ww, hh) => {
    canvas.drawRect(CK.XYWHRect(0, 0, ww, hh), paint("fill", color(rgb(Colors.cardPaperEdge))));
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

// ─── Faces ────────────────────────────────────────────────────────────────────
//
// White paper under the lamp over the table, with its marks and its figure set into it as enamel (`art/cards/inlay.mjs`).
// A figure is the picture of `art/cards/figures`, its colours and drawing its own; the light at its rim is the marks'.

const FACE_QUALITY = 50;
/** A mark's colour in the paper's light, and the lamp's own colour where it is mirrored. */
const BODY = 0.98;
const LAMP = [1, 0.96, 0.9];
/** How much of the soft shadow a figure's picture has round it stays: it lies in the paper, not over it. */
const FIGURE_SHADOW = 0.45;
const LINEAR = Float64Array.from({ length: 256 }, (_, v) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
const encoded = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055));

const faceSize = (w) => [w, Math.round((w * FACE_H) / FACE_W)];

/** What is drawn in the face's units on `ground`, as `w` by `h` pixels. */
function readFace([w, h], ground, draw) {
  const snap = snapshot(w, h, (canvas) => {
    canvas.clear(ground);
    canvas.scale(w / FACE_W, w / FACE_W);
    draw(canvas);
  });
  const px = snap.readPixels(0, 0, UNPREMUL(w, h));
  snap.delete();
  return px;
}

/** Every mark out of its cell on `sheet`. */
const cells = (sheet, marks, blend) => (canvas) => {
  const p = new CK.Paint();
  p.setBlendMode(blend);
  for (const mark of marks) {
    const { x, y, h: tall } = cellOf(mark.cell);
    const src = CK.XYWHRect((x - SHEET.cell / 2) * SHEET.px, (y - tall / 2) * SHEET.px, SHEET.cell * SHEET.px, tall * SHEET.px);
    canvas.drawImageRectOptions(sheet, src, CK.XYWHRect(mark.x - SHEET.cell / 2, mark.y - tall / 2, SHEET.cell, tall), CK.FilterMode.Linear, CK.MipmapMode.Linear, p);
  }
};
const outlines = (marks) => (canvas) => {
  for (const mark of marks) canvas.drawPath(CK.Path.MakeFromSVGString(mark.d), paint("fill", CK.WHITE));
};

const grey = (w, h, field) => {
  const px = new Uint8Array(w * h * 4).fill(255);
  field.forEach((v, i) => px.fill(encoded(v), 4 * i, 4 * i + 3));
  return CK.MakeImage(UNPREMUL(w, h), px, w * 4);
};
const inlaidMarks = () => {
  const sheet = drawSheet();
  const [w, h] = [sheet.width(), sheet.height()];
  const px = sheet.readPixels(0, 0, UNPREMUL(w, h));
  const { keeps, mirrors } = inlaid(Float64Array.from({ length: w * h }, (_, i) => px[4 * i] / 255), w, h, SHEET.px);
  return { keeps: grey(w, h, keeps), mirrors: grey(w, h, mirrors) };
};
const MARKS = inlaidMarks();

/** The bare paper of every face, in linear light: open to the lamp, and under it on what is set in. */
const PAPER = (() => {
  const [w, h] = faceSize(BAKED.face);
  const [head, foot] = CardFaceGradient.map((c) => rgb(c).map((v) => LINEAR[v]));
  const [k, r] = [w / FACE_W, cardRadius(FACE_W)];
  const [light, lit] = [new Float64Array(w * h * 3), new Float64Array(w * h)];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [u, v] = [(x + 0.5) / w, (y + 0.5) / h];
      const { falls, sheen } = lampAt(u, v);
      const [ux, uy] = [(x + 0.5) / k, (y + 0.5) / k];
      const [dx, dy] = [Math.min(ux, FACE_W - ux), Math.min(uy, FACE_H - uy)];
      const [sx, sy] = [ux > FACE_W / 2 ? 1 : -1, uy > FACE_H / 2 ? 1 : -1];
      const round = dx < r && dy < r;
      const out = Math.hypot(r - dx, r - dy) || 1;
      const away = round ? (0.35 * sx * (r - dx) + 0.8 * sy * (r - dy)) / out : dx < dy ? 0.35 * sx : 0.8 * sy;
      const edge = cutEdge(round ? r - out : Math.min(dx, dy), away);
      lit[y * w + x] = sheen;
      for (let c = 0; c < 3; c++) light[3 * (y * w + x) + c] = (head[c] + (foot[c] - head[c]) * v ** 1.15) * falls * edge.keeps * (1 + 0.035 * sheen * LAMP[c]) + edge.mirrors;
    }
  return { light, lit };
})();

function drawFace(marks, ink, figure) {
  const [w, h] = faceSize(BAKED.face);
  const keeps = readFace([w, h], CK.WHITE, cells(MARKS.keeps, marks, CK.BlendMode.Multiply));
  const mirrors = readFace([w, h], CK.BLACK, cells(MARKS.mirrors, marks, CK.BlendMode.Lighten));
  const enamel = readFace([w, h], CK.BLACK, outlines(marks));
  const tone = rgb(ink).map((v) => LINEAR[v]);
  const px = new Uint8Array(w * h * 4).fill(255);
  const set = figure && setIn(figure, w, h);
  for (let i = 0; i < w * h; i++) {
    const on = enamel[4 * i] / 255;
    const catches = 0.6 + 0.5 * PAPER.lit[i];
    for (let c = 0; c < 3; c++) {
      let v = (PAPER.light[3 * i + c] * (1 - on) + BODY * tone[c] * on) * LINEAR[keeps[4 * i]] + LINEAR[mirrors[4 * i]] * catches * LAMP[c];
      if (set) {
        const [a, own] = [set.alpha[i], LINEAR[set.px[4 * i + c]]];
        // The picture was laid on in the screen's own values; its half-clear rim keeps its look only so.
        const laid = LINEAR[Math.round(encoded(v * set.keeps[i]) * (1 - a) + set.px[4 * i + c] * a)];
        v = a === 0 ? v * set.keeps[i] : a < 1 ? laid : own * set.keeps[i] + set.mirrors[i] * catches * LAMP[c];
      }
      px[4 * i + c] = encoded(v);
    }
  }
  return encode(w, h, px, FACE_QUALITY);
}

/** A figure in its place on the face, its shape set into the paper like a mark's. */
function setIn(figure, w, h) {
  const { left, top, width, height } = pictureRect(w, h);
  const snap = snapshot(w, h, (canvas) =>
    canvas.drawImageRectOptions(figure, CK.XYWHRect(0, 0, figure.width(), figure.height()), CK.XYWHRect(left, top, width, height), CK.FilterMode.Linear, CK.MipmapMode.Linear, null)
  );
  const px = snap.readPixels(0, 0, UNPREMUL(w, h));
  snap.delete();
  // Its shadow is never darker than 0.36 (art/cards/finish.py): past that it is the figure.
  const solid = Float64Array.from({ length: w * h }, (_, i) => Math.min(1, Math.max(0, (px[4 * i + 3] / 255 - 0.4) / 0.5)));
  const alpha = Float64Array.from(solid, (s, i) => (s >= 1 ? 1 : (px[4 * i + 3] / 255) * (FIGURE_SHADOW + (1 - FIGURE_SHADOW) * s)));
  return { px, alpha, ...inlaid(solid, w, h, w / FACE_W, false) };
}

/** A suit's colours: the deck's own, and the four-colour deck's where it has another. */
const INKS = { spades: { "": Colors.spade }, hearts: { "": Colors.heart }, diamonds: { "": Colors.diamond, _blue: Colors.diamondBlue }, clubs: { "": Colors.club, _green: Colors.clubGreen } };
const COURT = { J: "jack", Q: "queen", K: "king", A: "ace" };
const faces = [
  ...SUITS.flatMap((suit) =>
    RANKS.flatMap((rank) => Object.entries(INKS[suit]).map(([deck, ink]) => ({ name: `${COURT[rank] ?? rank}_of_${suit}${deck}`, marks: marksOf(rank, suit), ink, figure: rank in COURT })))
  ),
  { name: "joker_colored", marks: marksOf("joker_colored"), ink: Colors.heart, figure: true },
  { name: "joker_bw", marks: marksOf("joker_bw"), ink: Colors.cardInk, figure: true },
];

const save = (name, bytes) => writeFileSync(path.join(outDir, `${name}.webp`), bytes);
for (const folder of ["faces", "mid", "large"]) mkdirSync(path.join(outDir, folder), { recursive: true });
for (const { name, marks, ink, figure } of faces) save(`faces/${name}`, drawFace(marks, ink, figure ? drawing("cards", "figures", `${name}.webp`) : null));
for (const [id, spec] of Object.entries(CardBacks)) {
  for (const [suffix, density] of DENSITIES) save(`back_${id}${suffix}`, render(CARD_BACK_W(BASE_SCALE * density), CARD_BACK_H(BASE_SCALE * density), drawBack(spec)));
  save(`mid/back_${id}`, render(CARD_BACK_W(BAKED.midBack), CARD_BACK_H(BAKED.midBack), drawBack(spec)));
  /** The same for a back drawn past the table's own size, in a single density. */
  save(`large/back_${id}`, render(CARD_BACK_W(BAKED.largeBack), CARD_BACK_H(BAKED.largeBack), drawBack(spec, LARGE_HAT)));
}
