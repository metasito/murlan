// Draws a store picture or a social poster: the layers of its design (designs.ts), back to front, under its words.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Browser } from "@playwright/test";
import { Colors, Enamel, withAlpha } from "../../lib/tokens.ts";
import { mulberry32 } from "../../lib/game/simulate.ts";
import { pictureOf } from "./kit.ts";

export interface Size {
  w: number;
  h: number;
}
export interface Words {
  kicker: string;
  /** A line break in it is a line of the poster; the last line is the gold one. */
  title: string;
  foot?: string;
}

type At = readonly [x: number, y: number];
/** Boxes nothing thrown may lie in. */
export type Clear = readonly (readonly [left: number, top: number, right: number, bottom: number])[];
/** Stage pixels throughout. `at` is a middle, `turn` a CSS transform. */
export type Layer =
  | { kind: "glow"; at: At; r: number; colour: string }
  | { kind: "rays"; at: At; r: number; colour: string; seed: number }
  | { kind: "ring"; at: At; r: number; flat?: number; turn?: string }
  | { kind: "boom"; at: At; r: number; seed: number }
  | { kind: "sparks"; at: At; from: number; to: number; count: number; seed: number; clear?: Clear }
  | { kind: "pieces"; at: At; from: number; to: number; count: number; size: readonly [number, number]; seed: number; blur: number; clear?: Clear }
  /** `round`: its corners, as a share of its height. `bare`: with no phone drawn round it. */
  | { kind: "screen"; at: At; w: number; turn: string; round?: number; bare?: true }
  /** A piece of the screen lifted out of it: left, top, width and height as shares of the screen, so any size of it works. */
  | { kind: "lift"; from: readonly [number, number, number, number]; at: At; w: number; turn?: string; round: number; ringed?: true }
  | { kind: "art"; file: string; at: At; h: number; turn?: string; look?: Look; lit?: true }
  | { kind: "card"; face: string; at: At; h: number; turn?: string };

export interface Design {
  stage: Size;
  /** Lit middle, edge and corner of the ground, and where the light stands on it. */
  ground: readonly [string, string, string];
  light: At;
  layers: readonly Layer[];
  /** The box the words fill, centred in its height, from its left (or its middle) and top. */
  words: { at: At; w: number; h: number; turn: number; middle?: true };
  /** The logo's middle and width, and whether the foot line stands under it. */
  logo?: { at: At; w: number; foot?: true };
}

const JPEG_QUALITY = 88;
/** No line of a title is set smaller than this share of the stage's width: it would not read as a thumbnail, which a lying picture is wider in. */
const leastLine = ({ w, h }: Size) => w * (w > h ? 0.046 : 0.1);
export const SUITS = ["heart", "spade", "diamond", "club"] as const;
const PIECE = [Colors.action, "#EE2A1F", "#FFFFFF", "#22242E"];
const CARD_SHAPE = 585 / 416;

/** Eyes for the figures' blank faces: the lines of components/parts/Eyes.tsx, placed as components/parts/Portrait.tsx places them. */
type Look = keyof typeof LOOKS;
const slant = (dx: number, dy: number) => [-1, 1].map((s) => `M${s * 90 - dx} ${-s * dy}q${dx} ${s * dy} ${2 * dx} ${2 * s * dy}`).join("");
const LOOKS = {
  hard: { thick: 44, d: slant(28, -10) },
  cross: { thick: 48, d: slant(34, -16) },
  glad: { thick: 40, d: "M-136 24q44 -76 88 0M48 24q44 -76 88 0" },
  proud: { thick: 36, d: "M-140 -24q42 -70 84 0M56 -24q42 -70 84 0M-54 42h108q-14 42 -54 42t-54 -42zM-30 60h60" },
} as const;
const EYES: Record<string, At> = { crown: [0.425, 0.88], horns: [0.588, 0.875], nightcap: [0.452, 0.875], cone: [0.425, 0.88], topper: [0.588, 0.875] };
const PLATE = { x: -0.1, y: -0.11, w: 1.2, h: 1.62 };

const dataUrl = (file: string, type: string) => `data:${type};base64,${readFileSync(file).toString("base64")}`;
const centred = ([x, y]: At, w: number, h: number, turn = "") => `left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;transform:${turn || "none"};`;

function eyes(file: string, look: Look, h: number): string {
  const [, who, hat] = /(bot|person)_(\w+)\.webp$/.exec(file)!;
  const card = h / PLATE.h;
  const { thick, d } = LOOKS[look];
  return `<svg style="left:${(EYES[hat][0] - PLATE.x) * card}px;top:${(EYES[hat][1] - PLATE.y) * card}px;overflow:visible" width="1" height="1"><path transform="scale(${card / 1000})" d="${d}" fill="none" stroke="${Enamel.eyes[who as "bot" | "person"]}" stroke-width="${thick}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

const inside = (clear: Clear | undefined, [x, y]: At, reach: number) => clear?.some(([l, t, r, b]) => x > l - reach && x < r + reach && y > t - reach && y < b + reach);

/** A spiked plate; one seed gives plates that lie inside each other. */
function spikes(r: number, seed: number): string {
  const rng = mulberry32(seed);
  const count = 19;
  return Array.from({ length: count * 2 }, (_, i) => {
    const far = i % 2 === 0 ? r * (0.82 + 0.3 * rng()) : r * 0.66;
    const a = ((i + 0.5 * (rng() - 0.5)) / (count * 2)) * Math.PI * 2;
    return `${(Math.cos(a) * far * 1.3).toFixed(1)},${(Math.sin(a) * far * 0.9).toFixed(1)}`;
  }).join(" ");
}

/** `screen` is what the phone shows. */
export function drawn(layer: Layer, art: (file: string) => string, screen: (Size & { src: string }) | undefined): string {
  switch (layer.kind) {
    case "glow":
      return `<i style="${centred(layer.at, layer.r * 2, layer.r * 2)}mix-blend-mode:screen;background:radial-gradient(closest-side, ${layer.colour}, ${withAlpha(layer.colour, 0.45)} 38%, ${withAlpha(layer.colour, 0)})"></i>`;
    case "rays": {
      const rng = mulberry32(layer.seed);
      const stops: string[] = [];
      for (let a = 0; a < 354; ) {
        const [gap, wide] = [5 + rng() * 13, 2 + rng() * 9];
        const lit = withAlpha(layer.colour, 0.25 + 0.55 * rng());
        const clear = withAlpha(layer.colour, 0);
        stops.push(`${clear} ${a + gap}deg`, `${lit} ${a + gap + 0.5}deg`, `${lit} ${a + gap + wide}deg`, `${clear} ${a + gap + wide + 0.5}deg`);
        a += gap + wide + 0.5;
      }
      return `<i style="${centred(layer.at, layer.r * 2, layer.r * 2)}mix-blend-mode:screen;background:conic-gradient(${stops.join(",")});mask:radial-gradient(closest-side, #000 10%, transparent)"></i>`;
    }
    case "ring":
      return `<i style="${centred(layer.at, layer.r * 2, layer.r * 2 * (layer.flat ?? 1), layer.turn)}mix-blend-mode:screen;background:radial-gradient(closest-side, transparent 76%, rgba(255,190,90,.12) 84%, rgba(255,214,130,.6) 93%, #FFF6DC 96%, rgba(255,240,200,.3) 98%, transparent)"></i>`;
    case "boom": {
      const { at: [x, y], r, seed } = layer;
      const plate = (size: number, fill: string, more: string) => `<polygon points="${spikes(size, seed)}" fill="${fill}" ${more}/>`;
      return `<svg style="left:${x}px;top:${y}px;overflow:visible;filter:drop-shadow(0 ${r * 0.03}px ${r * 0.05}px rgba(20,0,0,.6))" width="1" height="1"><defs>
        <radialGradient id="hot${seed}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${r}"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".32" stop-color="#FFF6D0"/><stop offset=".6" stop-color="${Colors.action}"/><stop offset="1" stop-color="#FF9A1F"/></radialGradient>
        <radialGradient id="red${seed}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${r * 1.2}"><stop offset=".5" stop-color="#FF6A1F"/><stop offset="1" stop-color="#D9160C"/></radialGradient></defs>
        ${plate(r * 1.2, `url(#red${seed})`, `stroke="#14060A" stroke-width="${r * 0.036}" stroke-linejoin="round"`)}${plate(r * 0.98, `url(#hot${seed})`, `stroke="#FFF3C8" stroke-width="${r * 0.014}" stroke-linejoin="round"`)}</svg>`;
    }
    case "sparks": {
      const rng = mulberry32(layer.seed);
      const lines = Array.from({ length: layer.count }, (_, i) => {
        const a = ((i + rng()) / layer.count) * 360;
        const start = layer.from + (layer.to - layer.from) * rng() ** 1.5;
        const long = 40 + 190 * rng();
        const thick = 3 + 8 * rng();
        const middle = start + long / 2;
        const [dx, dy] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
        if (inside(layer.clear, [layer.at[0] + dx * middle, layer.at[1] + dy * middle], long / 2)) return "";
        return `<path transform="rotate(${a.toFixed(1)})" d="M${start} 0L${start + long} ${-thick / 2}q${thick} ${thick / 2} 0 ${thick}z" fill="${rng() < 0.4 ? "#FFFFFF" : "#FFD45E"}" opacity="${(0.55 + 0.45 * rng()).toFixed(2)}"/>`;
      });
      return `<svg style="left:${layer.at[0]}px;top:${layer.at[1]}px;overflow:visible;filter:drop-shadow(0 0 10px #FF9A2E)" width="1" height="1">${lines.join("")}</svg>`;
    }
    case "pieces": {
      const rng = mulberry32(layer.seed);
      return Array.from({ length: layer.count }, (_, i) => {
        const a = ((i + 0.8 * rng()) / layer.count) * Math.PI * 2;
        const share = Math.sqrt(rng());
        const far = layer.from + (layer.to - layer.from) * share;
        const at: At = [layer.at[0] + Math.cos(a) * far, layer.at[1] + Math.sin(a) * far * 0.72];
        const size = layer.size[0] + (layer.size[1] - layer.size[0]) * share * (0.6 + 0.4 * rng());
        const turn = `rotate(${Math.round(rng() * 360)}deg) rotateY(${Math.round(rng() * 62)}deg)`;
        const colour = PIECE[Math.floor(rng() * PIECE.length)];
        if (inside(layer.clear, at, size * 0.55)) return "";
        return `<i class="piece ${SUITS[i % SUITS.length]}" style="${centred(at, size, size, turn)}background-color:${colour};filter:blur(${layer.blur}px)"></i>`;
      }).join("");
    }
    case "screen": {
      const h = (layer.w * screen!.h) / screen!.w;
      const round = h * (layer.round ?? 0.1);
      return `<b class="device${layer.bare ? " bare" : ""}" style="${centred(layer.at, layer.w, h, layer.turn)}border-radius:${round}px"><img src="${screen!.src}" alt="" style="border-radius:${round}px"></b>`;
    }
    case "lift": {
      const [x, y, w, h] = layer.from;
      const all = { w: layer.w / w, h: ((layer.w / w) * screen!.h) / screen!.w };
      return `<b class="lift${layer.ringed ? " ringed" : ""}" style="${centred(layer.at, layer.w, all.h * h, layer.turn)}border-radius:${layer.round}px;background-size:${all.w}px ${all.h}px;background-position:${-x * all.w}px ${-y * all.h}px"></b>`;
    }
    case "art":
      return `<b class="art" style="left:${layer.at[0]}px;top:${layer.at[1]}px;height:${layer.h}px;transform:translate(-50%,-50%) ${layer.turn ?? ""};filter:${layer.lit ? "brightness(1.28) saturate(1.12)" : ""} drop-shadow(0 ${layer.h * 0.03}px ${layer.h * 0.035}px rgba(0,0,10,.5))"><img src="${art(layer.file)}" alt="" style="height:${layer.h}px">${layer.look ? eyes(layer.file, layer.look, layer.h) : ""}</b>`;
    case "card": {
      const w = layer.h / CARD_SHAPE;
      return `<b class="card" style="${centred(layer.at, w, layer.h, layer.turn)}border-radius:${w * 0.07}px"><img src="${art(`assets/images/cards/faces/${layer.face}.webp`)}" alt="" style="border-radius:${w * 0.07}px"></b>`;
    }
  }
}

/** The logo's own letters: a face, its side, and the black slab both stand on. */
function lettered(line: string, gold: boolean): string {
  const under = (n: number, colour: string, by: number) => Array.from({ length: n }, (_, i) => `0 ${(((i + 1) * by) / n).toFixed(4)}em 0 ${colour}`).join(",");
  return `<span class="line" data-gold="${gold}"><s style="text-shadow:${under(10, "#07080D", 0.115)}">${line}</s><s class="side" style="text-shadow:${under(8, gold ? Colors.actionSide : "#9A9DB0", 0.05)}">${line}</s><em>${line}</em></span>`;
}

export async function framed(browser: Browser, root: string, design: Design, words: Words, size: Size, out: string, capture?: string): Promise<void> {
  const screen = capture === undefined ? undefined : { src: dataUrl(capture, "image/png"), ...pictureOf(readFileSync(capture))! };
  const page = await browser.newPage({ viewport: { width: size.w, height: size.h } });
  try {
    const { stage, ground, light, words: box, logo } = design;
    const at = (file: string) => path.join(root, file);
    const art = (file: string) => dataUrl(at(file), "image/webp");
    const lines = words.title.split("\n");
    await page.setContent(`<!doctype html><style>
      @font-face { font-family: T; src: url(${dataUrl(at("scripts/art/menus/fonts/passion-one-900.woff2"), "font/woff2")}); }
      @font-face { font-family: K; src: url(${dataUrl(at("assets/fonts/SpecialGothic_Title.ttf"), "font/ttf")}); }
      * { margin: 0; box-sizing: border-box; }
      body { overflow: hidden; background: ${ground[2]}; }
      main { position: relative; width: ${stage.w}px; height: ${stage.h}px; overflow: hidden; transform-origin: 0 0; transform: scale(${size.w / stage.w}, ${size.h / stage.h});
        background: radial-gradient(${stage.w * 0.72}px ${stage.h * 1.05}px at ${light[0]}px ${light[1]}px, ${ground[0]}, ${ground[1]} 52%, ${ground[2]}); }
      main > * { position: absolute; display: block; }
      main > svg, .art svg { position: absolute; }
      .piece { background-size: 100% 100%; background-blend-mode: multiply; mask-size: 100% 100%; }
      ${SUITS.map((suit) => `.${suit} { background-image: url(${art(`assets/images/room/suit_${suit}.webp`)}); mask-image: url(${art(`assets/images/room/suit_${suit}.webp`)}); }`).join("\n")}
      ${screen ? `.lift { background-image: url(${screen.src}); }` : ""}
      .device { padding: 0; box-shadow: 0 0 0 5px #05060A, 0 0 0 17px #15171F, 0 0 0 21px #7D8294, 0 0 0 24px #2A2D38, 0 70px 110px 10px rgba(0,0,12,.6); }
      .bare { box-shadow: 0 0 0 8px ${withAlpha(Colors.white, 0.9)}, 0 40px 80px 10px rgba(0,0,12,.6); }
      .device img, .card img { display: block; width: 100%; height: 100%; }
      .lift { box-shadow: 0 34px 60px rgba(0,0,12,.6); }
      .ringed { box-shadow: 0 0 0 7px ${Colors.action}, 0 34px 60px rgba(0,0,12,.6); }
      .card { box-shadow: 0 0 0 1px rgba(40,30,30,.22), 0 3px 0 ${Colors.cardLip}, 0 26px 44px rgba(10,0,10,.45); }
      .art img { display: block; }
      h1 { left: ${box.at[0]}px; top: ${box.at[1]}px; width: ${box.w}px; font-weight: normal; text-transform: uppercase; text-align: ${box.middle ? "center" : "left"}; white-space: nowrap;
        transform-origin: ${box.middle ? "50%" : "0"} 0; transform: ${box.middle ? "translateX(-50%) " : ""}rotate(${box.turn}deg); filter: drop-shadow(0 22px 26px rgba(0,0,12,.5)); }
      .kicker { display: inline-block; padding: 0.34em 0.75em 0.36em; border-radius: 0.55em; font: 100px/1 K; text-transform: none; color: ${Enamel.ivory.ink};
        background: linear-gradient(${Enamel.ivory.lit}, ${Enamel.ivory.foot}); box-shadow: 0 0.1em 0 ${Enamel.ivory.side}; }
      .line { display: block; position: relative; width: max-content; font: 100px/0.8 T; ${box.middle ? "margin: 0 auto;" : ""} }
      .line s, .line em { font-style: normal; text-decoration: none; }
      .line s { position: absolute; left: 0; top: 0; color: #07080D; -webkit-text-stroke: 0.15em #07080D; paint-order: stroke; }
      .line .side { -webkit-text-stroke: 0; color: ${Colors.actionSide}; }
      .line em { position: relative; background: linear-gradient(#FFFFFF 30%, #E4E5EE 82%); background-clip: text; color: transparent; }
      .line[data-gold="true"] em { background: linear-gradient(#FFE34A 18%, ${Colors.action} 52%, #FFB01F 88%); background-clip: text; }
      .logo { width: max-content; text-align: center; transform: translate(-50%, -50%); font: 38px/1 K; color: ${Colors.white}; text-shadow: 0 3px 12px rgba(0,0,12,.7); }
      .logo img { display: block; margin: 0 auto 22px; filter: drop-shadow(0 14px 22px rgba(0,0,12,.5)); }
    </style><main>${design.layers.map((layer) => drawn(layer, art, screen)).join("")}
      <h1><span class="kicker">${words.kicker}</span>${lines.map((line, i) => lettered(line, i === lines.length - 1)).join("")}</h1>
      ${logo ? `<div class="logo" style="left:${logo.at[0]}px;top:${logo.at[1]}px"><img src="${art("public/logo.webp")}" width="${logo.w}">${logo.foot ? words.foot : ""}</div>` : ""}</main>`);
    const { faces, least } = await page.evaluate(
      async ({ w, h, short }) => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((img) => img.decode()));
        const kicker = document.querySelector<HTMLElement>(".kicker")!;
        const set = [...document.querySelectorAll<HTMLElement>(".line")];
        // Every line fills the box's width, up to a height no line may take from the others; then all shrink to its height.
        const wide = set.map((line) => Math.min((100 * w) / line.offsetWidth, h * (set.length > 2 ? 0.29 : 0.5)));
        const note = Math.min((100 * w * 0.86) / kicker.offsetWidth, short * 0.058);
        const [gap, tall] = [short * 0.05, 0.8 + 0.12];
        const fit = Math.min(1, (h - note * 1.7 - gap) / (wide.reduce((a, b) => a + b, 0) * tall));
        kicker.style.fontSize = `${note}px`;
        set.forEach((line, i) => {
          line.style.fontSize = `${wide[i] * fit}px`;
          line.style.marginTop = i === 0 ? `${gap}px` : `${wide[i] * fit * 0.12}px`;
        });
        const block = kicker.parentElement!;
        block.style.top = `${block.offsetTop + (h - block.offsetHeight) / 2}px`;
        return { faces: document.fonts.check("20px T") && document.fonts.check("20px K"), least: Math.min(...wide.map((size) => size * fit)) };
      },
      { w: box.w, h: box.h, short: Math.min(stage.w, stage.h) }
    );
    if (!faces) throw new Error("the title's fonts did not load");
    if (least < leastLine(stage)) throw new Error(`"${words.title}" does not fit its box: its smallest line is ${Math.round(least)}px`);
    await page.screenshot({ path: out, type: "jpeg", quality: JPEG_QUALITY });
  } finally {
    await page.close();
  }
}
