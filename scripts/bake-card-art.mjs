// Bakes the cards' backs and faces into assets/images/cards/.
//
//   node scripts/bake-card-art.mjs [outDir]
//
// CanvasKit's wasm raster and WebP encoder are the same bytes on
// every OS, which tests/tooling/cardArt.test.ts relies on; a browser canvas is not.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { CardBacks, CardFaceGradient, Colors } from "../lib/tokens.ts";
import { BAKED, CARD_BACK_H, CARD_BACK_W, cardRadius, pictureRect } from "../components/cardFaceModel.ts";
import { cornerCell, edgeCell, GLINT_AT, GLINT_CARDS, GLINT_SHEET } from "../components/table/glintSheet.ts";
import { CK, cellOf, FACE_H, FACE_W, marksOf, RANKS, SHEET, SUITS } from "./art/cards/lacquer.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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

function encode(w, h, px, quality = QUALITY) {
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
const BACK = { edge: 0.041, corner: 0.049, line: 0.103, lineW: 0.011, hat: 0.675, light: 0.42 };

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
// White paper with its marks in raised lacquer: `lacquer.py` renders how much light every mark keeps and what it mirrors,
// and here each takes its place and its suit's colour. The figure of a court, an ace or a joker lies over it untouched.

const LACQUER = drawing("cards", "lacquer.webp");
/** The body and the shine, one over the other on that sheet. */
const [BODY, SHINE] = [0, SHEET.down * SHEET.cell];
const FACE_QUALITY = 47;
/** How much of what the lacquer mirrors is seen. */
const GLOSS = 0.5;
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

/** Every mark out of its cell on `sheet`, `from` units down it. */
const cells = (sheet, marks, from, blend) => (canvas) => {
  const p = new CK.Paint();
  p.setBlendMode(blend);
  for (const mark of marks) {
    const { x, y, h: tall } = cellOf(mark.cell);
    const src = CK.XYWHRect((x - SHEET.cell / 2) * SHEET.px, (from + y - tall / 2) * SHEET.px, SHEET.cell * SHEET.px, tall * SHEET.px);
    canvas.drawImageRectOptions(sheet, src, CK.XYWHRect(mark.x - SHEET.cell / 2, mark.y - tall / 2, SHEET.cell, tall), CK.FilterMode.Linear, CK.MipmapMode.Linear, p);
  }
};
const outlines = (marks) => (canvas) => {
  for (const mark of marks) canvas.drawPath(CK.Path.MakeFromSVGString(mark.d), paint("fill", CK.WHITE));
};

function drawFace(marks, ink, figure) {
  const [w, h] = faceSize(BAKED.face);
  const body = readFace([w, h], CK.WHITE, cells(LACQUER, marks, BODY, CK.BlendMode.Multiply));
  const shine = readFace([w, h], CK.BLACK, cells(LACQUER, marks, SHINE, CK.BlendMode.Lighten));
  const lacquer = readFace([w, h], CK.BLACK, outlines(marks));
  const [head, foot, tone] = [...CardFaceGradient, ink].map((c) => rgb(c).map((v) => LINEAR[v]));
  const px = new Uint8Array(w * h * 4).fill(255);
  for (let i = 0; i < px.length; i += 4) {
    const on = lacquer[i] / 255;
    const down = Math.floor(i / 4 / w) / (h - 1);
    for (let c = 0; c < 3; c++) px[i + c] = encoded(((head[c] + (foot[c] - head[c]) * down) * (1 - on) + tone[c] * on) * LINEAR[body[i]] + GLOSS * on * LINEAR[shine[i]]);
  }
  if (!figure) return encode(w, h, px, FACE_QUALITY);
  const face = CK.MakeImage(UNPREMUL(w, h), px, w * 4);
  const { left, top, width, height } = pictureRect(w, h);
  const snap = snapshot(w, h, (canvas) => {
    canvas.drawImage(face, 0, 0);
    canvas.drawImageRectOptions(figure, CK.XYWHRect(0, 0, figure.width(), figure.height()), CK.XYWHRect(left, top, width, height), CK.FilterMode.Linear, CK.MipmapMode.Linear, null);
  });
  const bytes = snap.encodeToBytes(CK.ImageFormat.WEBP, FACE_QUALITY);
  snap.delete();
  return bytes;
}

// ─── Glints ───────────────────────────────────────────────────────────────────
//
// What a card mirrors of the viewer's own lamp as that passes over it (components/table/handGlint.tsx): a warm edge along
// the rank and suit in its corner, gold where it is faint, and the card's own edge, gilt, with a bloom of it on the cloth
// over the card. Open paper has nothing in it. Every
// corner twice on one sheet, the edge on another, the light still to its left and the light past it.

const GLINTS = drawing("cards", "glint.webp");
const GLINT = {
  faint: [255, 176, 72], full: [255, 240, 208], steps: { corners: 7, edge: 20 }, crest: { black: 0.12, red: 0.3 },
  /** The card's gilt edge, along its top and down the side the light is on: its gold, how far in it is solid and how far it reaches, in units, and where the side is gone, in shares of what is drawn. `bloom` is what of it stands over the card, on the cloth. */
  edge: { gold: [250, 156, 34], solid: 0.7, reach: 5.4, side: 0.95, bloom: { gold: [255, 196, 96], light: 0.8 } },
};
/** At full quality it is kept without loss: the same few golds and the same marks over and over, which is also the least there. Past sixteen colours, clear among them, a sheet stops packing its pixels. */
const LOSSLESS = 100;

/** Only where it is brightest: a whole flank alight would leave its mark paler. */
const crest = (v, from) => Math.max(0, (v - from) / (1 - from)) ** 1.1;

/** A sheet of `size`, drawn a point at a time: of one `gold`, or paler the brighter it is. */
function glintSheet({ w, h }, steps, draw) {
  const px = new Uint8Array(w * h * 4);
  draw((x, y, light, gold) => {
    const step = Math.round(steps * light) / steps;
    if (step === 0) return;
    const i = 4 * (y * w + x);
    for (let c = 0; c < 3; c++) px[i + c] = Math.round(gold ? gold[c] : GLINT.faint[c] + (GLINT.full[c] - GLINT.faint[c]) * step * step);
    px[i + 3] = Math.round(255 * step);
  });
  return encode(w, h, px, LOSSLESS);
}

const GLINT_FACE = faceSize(BAKED.glint);
const SIDES = ["left", "right"];

const drawCorners = () => glintSheet(GLINT_SHEET.corner, GLINT.steps.corners, (put) => {
  for (const [past, side] of SIDES.entries())
    for (const card of GLINT_CARDS) {
      const from = GLINT.crest[/hearts|diamonds/.test(card) ? "red" : "black"];
      const marks = marksOf(...card.split("_"));
      const seen = readFace(GLINT_FACE, CK.BLACK, cells(GLINTS, marks, past * SHEET.down * SHEET.cell, CK.BlendMode.Lighten));
      const to = cornerCell(card, side);
      for (let y = 0; y < to.h; y++) for (let x = 0; x < to.w; x++) put(to.x + x, to.y + y, crest(seen[4 * ((y + GLINT_AT.corner.y) * GLINT_FACE[0] + x)] / 255, from));
    }
});

const drawEdge = () => glintSheet(GLINT_SHEET.edge, GLINT.steps.edge, (put) => {
  const k = BAKED.glint / FACE_W;
  for (const [past, side] of SIDES.entries()) {
    const { gold, solid, reach, side: sinks, bloom } = GLINT.edge;
    const r = cardRadius(FACE_W);
    const to = edgeCell(side);
    const over = -GLINT_AT.edge.y;
    /** From full at the very edge to nothing `reach` in. */
    const lit = (inside) => (inside < 0 || inside >= reach ? 0 : (1 - Math.max(0, inside - solid) / (reach - solid)) ** 1.5);
    for (let y = 0; y < to.h; y++)
      for (let x = 0; x < to.w; x++) {
        const [ux, uy] = [(x + 0.5) / k, (y + 0.5 - over) / k];
        const near = past ? FACE_W - ux : ux;
        const inX = Math.min(ux, FACE_W - ux);
        const corner = inX < r && uy < r;
        const inside = corner ? r - Math.hypot(r - inX, r - uy) : uy;
        if (inside < 0) {
          const out = Math.max(0, 1 + inside / (over / k));
          put(to.x + x, to.y + y, bloom.light * out ** 2 * Math.min(1, inX / r), bloom.gold);
          continue;
        }
        const down = lit(corner ? inside : near) * Math.max(0, 1 - (y - over) / ((to.h - over) * sinks)) * 0.85;
        put(to.x + x, to.y + y, Math.max(lit(inside), down), gold);
      }
  }
});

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
for (const folder of ["faces", "large"]) mkdirSync(path.join(outDir, folder), { recursive: true });
for (const { name, marks, ink, figure } of faces) save(`faces/${name}`, drawFace(marks, ink, figure ? drawing("cards", "figures", `${name}.webp`) : null));
save("glint_corners", drawCorners());
save("glint_edge", drawEdge());
for (const [id, spec] of Object.entries(CardBacks)) {
  for (const [suffix, density] of DENSITIES) save(`back_${id}${suffix}`, render(CARD_BACK_W(BASE_SCALE * density), CARD_BACK_H(BASE_SCALE * density), drawBack(spec)));
  /** The same for a back drawn past the table's own size, in a single density. */
  save(`large/back_${id}`, render(CARD_BACK_W(BAKED.largeBack), CARD_BACK_H(BAKED.largeBack), drawBack(spec, LARGE_HAT)));
}
