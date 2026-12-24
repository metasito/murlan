// Regenerates assets/images/cards/courts/ — the twelve court figures drawn on J/Q/K.
//
//   node scripts/build-court-art.mjs
//
// Source: Byron Knoll's "Vector Playing Cards", public domain, mirrored at
// github.com/hayeah/playing-cards-assets. Downloaded on demand rather than
// vendored: the SVGs are ~7.5 MB and only the rendered pictures are shipped.
//
// The art is the source card's own framed figure. Its paper, its index and the two large suit marks in the
// frame's corners go: this app draws those itself, the marks in the colours of the deck the player chose.
// The crop is done in pixels after rendering, because an SVG root does not hide content outside its viewBox
// in every renderer.
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Colors } from "../lib/tokens.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "assets", "images", "cards", "courts");
const BASE = "https://raw.githubusercontent.com/hayeah/playing-cards-assets/master/svg-cards";

/** The frame on the source card, line included; COURT_ART_BOX in components/cardFaceModel.ts keeps its proportions. */
const FRAME = { x0: 0.1305, x1: 0.8715, y0: 0.0899, y1: 0.9122 };
/** The frame's width in pixels: 3x on a phone's hand card, 2x on a tablet's. */
const FRAME_W = 192;
const QUALITY = 82;
/**
 * Each pixel shares a little with its neighbours: the lace is one pixel fine, and a 2x phone draws the art at under
 * half size, where unsoftened it stipples. Not a CSS blur, which rounds a radius this small to nothing or to twice it.
 */
const SOFTEN = '<svg style="position:absolute;width:0;height:0"><filter id="soften" color-interpolation-filters="sRGB"><feConvolveMatrix order="3" kernelMatrix="1 2 1 2 8 2 1 2 1"/></filter></svg>';

const INKS = { gold: "#C19A3D", navy: "#22376B", mist: "#8C97B5", moss: "#8E7A45", pine: "#3D4250", red: Colors.heart, ink: Colors.cardInk };

const NAMES = ["jack", "queen", "king"].flatMap((r) => ["clubs", "diamonds", "hearts", "spades"].map((s) => `${r}_of_${s}`));

const skiaRequire = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
const CK = await skiaRequire("canvaskit-wasm/bin/full/canvaskit.js")({ locateFile: (f) => skiaRequire.resolve(`canvaskit-wasm/bin/full/${f}`) });

mkdirSync(OUT, { recursive: true });
const renderW = Math.round(FRAME_W / (FRAME.x1 - FRAME.x0));
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
let total = 0;
for (const name of NAMES) {
  const res = await fetch(`${BASE}/${name}.svg`);
  if (!res.ok) throw new Error(`${name}.svg: HTTP ${res.status}`);
  const svg = (await res.text()).replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/g, "");
  await page.setViewportSize({ width: renderW, height: 2 * renderW });
  await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${renderW}px;height:auto;filter:url(#soften)}</style>${svg}${SOFTEN}`);
  const { height, marks } = await page.evaluate((inks) => {
    const root = document.querySelector("svg");
    const card = root.getBoundingClientRect();
    const inkOf = ([r, g, b]) => {
      if (r > 200 && g > 190) return inks.gold;
      if (r > 150 && g < 60) return inks.red;
      if (b > 140) return g > 125 ? inks.mist : inks.navy;
      if (g > r && g > b) return g > 120 ? inks.moss : inks.pine;
      return inks.ink;
    };
    let marks = 0;
    for (const el of root.querySelectorAll("path,rect,polygon")) {
      const box = el.getBoundingClientRect();
      const [x, y, tall] = [(box.x + box.width / 2) / card.width, (box.y + box.height / 2) / card.height, box.height / card.height];
      const style = getComputedStyle(el);
      const rgb = (style.fill.match(/\d+/g) ?? []).map(Number);
      if (style.stroke !== "none") {
        el.style.stroke = inks.ink;
        if (rgb.length > 0) el.remove();
        continue;
      }
      const inCorner = (x > 0.2 && x < 0.32 && y < 0.25) || (x > 0.68 && x < 0.8 && y > 0.75);
      if (inCorner && tall > 0.14 && tall < 0.22) {
        el.remove();
        marks++;
      } else el.style.fill = inkOf(rgb);
    }
    return { height: card.height, marks };
  }, INKS);
  if (marks !== 2) throw new Error(`${name}: ${marks} corner marks found, not 2`);
  const png = await page.screenshot({
    omitBackground: true,
    clip: { x: Math.round(renderW * FRAME.x0), y: Math.round(height * FRAME.y0), width: FRAME_W, height: Math.round(height * (FRAME.y1 - FRAME.y0)) },
  });
  const image = CK.MakeImageFromEncoded(png);
  const webp = image.encodeToBytes(CK.ImageFormat.WEBP, QUALITY);
  image.delete();
  writeFileSync(path.join(OUT, `${name}.webp`), webp);
  total += webp.length;
}
await browser.close();
console.log(`${NAMES.length} files, ${(total / 1024).toFixed(0)} KB total`);
