// The home menu's geometry: where the logo, the words, the button, the links and the four cards
// stand in a window, and where a card stands on its way round the hand.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { TOUCH_TARGET_MIN } from "../lib/tokens.ts";
import { FRAME_TALL } from "./parts/frameModel.ts";
import { sides, type Insets } from "./rooms/stageChrome.ts";
import { clamp01, mix, smooth } from "../lib/timeline/easing.ts";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A card's centre in the window, and how it is turned. */
export interface CardPlace {
  x: number;
  y: number;
  scale: number;
  rx: number;
  ry: number;
  rz: number;
  /** How far the object has moved over into the strip that still shows, in card widths. */
  side: number;
}

export interface CardPose extends CardPlace {
  /** How dark the card is, 0 to 1. */
  dim: number;
  /** 0 for the front card's face, 1 for a waiting card's. */
  waiting: number;
  /** How much of its name a waiting card shows. */
  name: number;
  /** Paint order: the front card is 0, each one behind it lower. */
  depth: number;
}

export interface CardField {
  /** The front card's width; its height is `CARD_TALL` times that. */
  w: number;
  places: readonly CardPlace[];
  /** Where the front card swings out to while it goes round to the back. */
  arc: { x: number; y: number; ry: number };
  front: Box;
  /** The part of each waiting card that shows, nearest first. */
  strips: readonly Box[];
  /** A waiting card's name inside the card, before the card is scaled. */
  name: { x: number; w: number; size: number; top?: number; bottom?: number; lines: 1 | 2 };
}

export interface HomeLayout {
  landscape: boolean;
  /** How large the design is drawn here: 1 on an 844 × 390 window, or 390 × 844 upright. */
  k: number;
  logo: { x: number; y: number; w: number; h: number };
  /** `under`: how far below the title the next thing stands. */
  words: Box & { title: number; under: number; line: number; lineW: number };
  action: Box;
  links: Box;
  cards: CardField;
}

/** The cards stand in the frame the players do. */
export const CARD_TALL = FRAME_TALL;
/** The logo file's own proportions, 780 × 508. */
export const LOGO_ASPECT = 780 / 508;
/** The letters start this far into the logo's height: the hat hangs out to their left. */
const LOGO_LETTERS_X = 0.2539;

/** The windows the design is drawn for, lying down and upright. */
const LYING = { w: 844, h: 390 };
const UPRIGHT = { w: 390, h: 844 };

const DIM = [0, 0.08, 0.18, 0.28] as const;
/** Upright, where that strip is above the card in front. */
const SIDE = [0, 0.255, 0.23, 0.205] as const;
const BEHIND = DIM.length - 1;
/** On a strip wider than an object needs it moves over no further back than this, which its own panel is as wide as. */
export const SIDE_LEAST = 0.19;
/** What a card with its object `side` over shows of its face, in card widths, and what of that the object can fill. */
export const faceShown = (side: number) => {
  "worklet";
  return 0.92 - 2 * Math.max(SIDE_LEAST, side);
};
export const objectRoom = (side: number) => {
  "worklet";
  return faceShown(side) - 0.135;
};
/** What of a card's width its strip and twice that way over come to: its object stands in the middle of the strip. */
const STRIP_AND_SIDES = 0.93;
/** No name's line is wider than this, in its own font size: so much a letter, and some over for a short word of wide ones. */
const LETTER_W = 0.42;
const WORD_W = 0.4;
/** A waiting name starts this far clear of the card in front of it, and ends here, in card widths. */
const NAME_CLEAR = 0.0395;
const NAME_END = 0.955;
/** The longest title in any language, "Pass and play", in its own font size. */
const TITLE_EMS = 6.7;

/** The share of the whole deal between one card and the next. */
const DEAL_GAP = 0.12;

const DEG = Math.PI / 180;

export const TITLE_LEADING = 1.15;
/** What stands under the title keeps this far from it, and a control there this far from the button below. */
const underTitle = (k: number) => Math.max(10, 12 * k);
const CONTROL_CLEAR = 12;
const BRAND_CLEAR = 12;
/** How tall a link's glyph or word is drawn, lying down, in the middle of the box a finger has. */
export const linkTall = (k: number) => Math.max(18, 20 * k);

/** What the words keep off the front card, whose frame stands a little out of its place: no less on a window smaller than the design's. */
const frontClear = (k: number) => Math.max(14, 14 * k);

function landscapeLayout(vw: number, vh: number, insets: Insets): HomeLayout {
  const k = Math.min(vw / LYING.w, vh / LYING.h);
  const safe = sides(true, k, insets);
  const slackX = (vw - LYING.w * k) / 2;
  const slackY = vh - LYING.h * k;
  const linksH = Math.max(TOUCH_TARGET_MIN, 42 * k);
  const linksY = vh - linksH - 8 * k;
  const foot = linksY + (linksH - linkTall(k)) / 2 - Math.max(8, 10 * k);
  // A tablet's extra height goes to the cards first, then to what is read.
  const roomy = clamp01((vh / vw - LYING.h / LYING.w) / 0.22);
  const w = Math.min((foot - 17 * k) / CARD_TALL, vw * (0.283 + 0.054 * roomy));
  const cx = 427 * k + slackX - 18 * k * roomy;
  const cy = Math.min(vh * 0.481, foot - (w * CARD_TALL) / 2);
  const edge = cx + w / 2;
  const step = (vw - safe - edge) / BEHIND;
  const scales = [1, 0.885, 0.785, 0.695];
  const nameX = w * (1 + NAME_CLEAR) - step / scales[1];
  const wordsW = edge - w - safe;
  const turns = [-9, -16, -16, -16];
  const logoH = 106 * k;
  const col = slackY * 0.42;
  const actionY = col + 268 * k;
  const title = Math.min(35.5 * k, (wordsW - frontClear(k)) / TITLE_EMS);
  const under = underTitle(k);
  const wordsY = Math.min(col + 146 * k, actionY - CONTROL_CLEAR - TOUCH_TARGET_MIN - under - title * TITLE_LEADING);
  return {
    landscape: true,
    k,
    logo: { x: safe - LOGO_LETTERS_X * logoH, y: slackY * 0.22 + 15 * k, w: logoH * LOGO_ASPECT, h: logoH },
    words: { x: safe, y: wordsY, w: wordsW, h: actionY - wordsY, title, under, line: Math.max(13.5, 15 * k * (1 + 0.15 * roomy)), lineW: Math.min(250 * k, wordsW - frontClear(k)) },
    action: { x: safe, y: actionY, w: 196 * k, h: Math.max(48, 56 * k) },
    links: { x: safe, y: linksY, w: vw - 2 * safe, h: linksH },
    cards: {
      w,
      places: scales.map((scale, i) => ({
        x: i === 0 ? cx : edge + step * i - (w * scale * Math.cos(turns[i] * DEG)) / 2,
        y: cy,
        scale,
        rx: 0,
        ry: turns[i],
        rz: 0,
        side: i === 0 ? 0 : Math.max(SIDE_LEAST, (STRIP_AND_SIDES - step / (w * scale)) / 2),
      })),
      arc: { x: -w * 0.62, y: w * 0.1, ry: 58 },
      front: { x: cx - w / 2, y: cy - (w * CARD_TALL) / 2, w, h: w * CARD_TALL },
      strips: scales.slice(1).map((scale, i) => ({
        x: edge + step * i,
        y: cy - (w * CARD_TALL * scale) / 2,
        w: step,
        h: w * CARD_TALL * scale,
      })),
      name: { x: nameX, w: w * NAME_END - nameX, size: Math.max(22.8, 21.9 * k), bottom: w * 0.115, lines: 2 },
    },
  };
}

function portraitLayout(vw: number, vh: number, insets: Insets): HomeLayout {
  const k = Math.min(vw / UPRIGHT.w, vh / UPRIGHT.h);
  const safe = sides(false, k, insets);
  const logoH = Math.min(vh * 0.21 - 40, (vw * 0.56) / LOGO_ASPECT);
  const logoY = Math.max(12, insets.top);
  const linksH = 52;
  const links = { x: safe / 2, y: vh - Math.max(8, insets.bottom) - linksH, w: vw - safe, h: linksH };
  const actionH = Math.max(48, 60 * k);
  const action = { x: safe, y: links.y - 12 * k - actionH, w: vw - 2 * safe, h: actionH };
  const title = Math.max(26, 34 * k);
  const line = Math.max(13.5, 15 * k);
  const under = underTitle(k);
  const wordsH = title * TITLE_LEADING + under + TOUCH_TARGET_MIN;
  const words = { x: safe, y: action.y - CONTROL_CLEAR - wordsH, w: vw - 2 * safe, h: wordsH, title, under, line, lineW: vw - 2 * safe };
  const top = logoY + logoH + 10 * k;
  const room = words.y - 16 * k - top;
  const strip = Math.max(TOUCH_TARGET_MIN, 46 * k);
  const w = Math.min(vw * 0.6, (room - BEHIND * strip) / CARD_TALL);
  const cx = vw / 2;
  const slack = (room - BEHIND * strip - w * CARD_TALL) / 2;
  const frontY = top + slack + BEHIND * strip;
  const scales = [1, 0.955, 0.905, 0.855];
  return {
    landscape: false,
    k,
    logo: { x: (vw - logoH * LOGO_ASPECT) / 2, y: logoY, w: logoH * LOGO_ASPECT, h: logoH },
    words,
    action,
    links,
    cards: {
      w,
      places: scales.map((scale, i) => ({
        x: cx,
        y: frontY - strip * i + (w * CARD_TALL * scale) / 2,
        scale,
        rx: 0,
        ry: i === 0 ? -9 : 0,
        rz: 0,
        side: SIDE[i],
      })),
      arc: { x: -w * 0.75, y: w * 0.2, ry: 50 },
      front: { x: cx - w / 2, y: frontY, w, h: w * CARD_TALL },
      strips: scales.slice(1).map((scale, i) => ({ x: cx - (w * scale) / 2, y: frontY - strip * (i + 1), w: w * scale, h: strip })),
      name: { x: w * 0.1, w: w * 0.8, size: Math.max(16, 19 * k), top: Math.max(w * 0.07, strip * 0.28), lines: 1 },
    },
  };
}

/** The room round the logo, which is the name of this screen: lying down up to the front card. */
export function brandPlace({ landscape, logo, cards }: HomeLayout, width: number, { left, right }: Insets): { left: number; width: number; middle: number } {
  const from = left + BRAND_CLEAR;
  return { left: from, width: (landscape ? cards.front.x : width - right) - BRAND_CLEAR - from, middle: logo.y + logo.h / 2 };
}

export function homeLayout({ width, height }: { width: number; height: number }, insets: Insets): HomeLayout {
  return width > height ? landscapeLayout(width, height, insets) : portraitLayout(width, height, insets);
}

/** The size at which every line of a name fits the strip it stands in. */
export function nameSize(lines: readonly string[], room: { w: number; size: number }): number {
  const longest = Math.max(...lines.map((line) => line.length));
  return Math.min(room.size, room.w / (longest * LETTER_W + WORD_W));
}

/** No name on a waiting card is drawn smaller than this. */
const NAME_LEAST = 12;

/** What a line of a name is wide in its own font size, a letter at a time. */
const NARROW = /[fijlrtI ]/;
const lineEms = (line: string) => [...line].reduce((sum, letter) => sum + (NARROW.test(letter) ? 0.27 : 0.52), 0);

/** A name's lines on a waiting card: lying down its first word has one of its own, and wherever the least letters would be cut there is one more. */
export function nameLines(words: string, { name, places }: Pick<CardField, "name" | "places">): string[] {
  const fits = (line: string) => (lineEms(line) * NAME_LEAST) / places[1].scale <= name.w;
  const lines: string[] = [];
  let left = words;
  while (left.includes(" ") && (lines.length + 1 < name.lines || !fits(left))) {
    const gap = left.indexOf(" ");
    lines.push(left.slice(0, gap));
    left = left.slice(gap + 1);
  }
  return [...lines, left];
}

/** The one size all the names have, on the nearest waiting card: each further one draws its own that much larger, so that they are read as one. */
export const namesSize = (names: readonly (readonly string[])[], { name, places }: Pick<CardField, "name" | "places">, text = 1): number =>
  Math.max(NAME_LEAST / places[1].scale, Math.min(...names.map((lines) => nameSize(lines, { w: name.w, size: name.size * text }))));

/** How many places behind the front card `index` stands while the hand is turned to `turn`: above -1, at most 3. */
export function placesBehind(index: number, turn: number): number {
  "worklet";
  const count = BEHIND + 1;
  const u = (((index - turn) % count) + count) % count;
  return u > BEHIND ? u - count : u;
}

/** Nearer the front than any other: from here on what flies out of a card is the room's to draw and no longer the hand's. */
export function nearestFront(behind: number): boolean {
  "worklet";
  return Math.abs(behind) < 0.5;
}

/** How far the words go for one card turned, in the design's points, and the share of that turn after which they are gone: the next ones come only then. */
const WORDS_TRAVEL = 36;
const WORDS_GONE = 0.48;

/** How the words of a card so far behind stand: only the front one's are read, the next to it on their way. */
export function wordsPose(behind: number, k: number): { opacity: number; x: number } {
  "worklet";
  return { opacity: Math.max(0, 1 - Math.abs(behind) / WORDS_GONE), x: behind * WORDS_TRAVEL * k };
}

/** Which card is in front once the hand has been turned `turn` times, either way. */
export function frontAt(turn: number): number {
  "worklet";
  const count = BEHIND + 1;
  return ((Math.round(turn) % count) + count) % count;
}

/** How far a card `u` places behind the front one has still to come, 1 to 0, once `deal` of the hand is dealt: the back one first. */
export function undealt(u: number, deal: number): number {
  "worklet";
  const left = 1 - clamp01((deal - (BEHIND - Math.max(0, u)) * DEAL_GAP) / (1 - BEHIND * DEAL_GAP));
  return left * left * left;
}

/** How much of room `index` is seen over the rooms before it, while the hand is turned to `turn`: two neighbours cross without a third behind them. */
export function roomSeen(index: number, turn: number): number {
  "worklet";
  const share = (i: number) => Math.max(0, 1 - Math.abs(placesBehind(i, turn)));
  let under = 0;
  for (let i = 0; i < index; i++) under += share(i);
  const own = share(index);
  return own > 0 ? own / (own + under) : 0;
}

/** How far ahead a flick is read, in seconds, and its most, in cards: under a half, so a quick swipe turns one card and not two. */
const FLICK_S = 0.16;
const FLICK_MAX = 0.45;
/** The most one pan turns the hand, in cards. */
export const PAN_MAX = 2;

/**
 * Where a pan of the hand lands: the card its travel and flick aim at, no further than one pan
 * turns, stepping past a card that cannot be reached. A pan the system cancels — a notification
 * shade, a call — lands back at `aim`: it was never let go.
 */
export function panLanding({ turn, aim, speed, blocked, canceled }: { turn: number; aim: number; speed: number; blocked: readonly boolean[]; canceled: boolean }): number {
  "worklet";
  if (canceled) return aim;
  const flick = Math.max(-FLICK_MAX, Math.min(FLICK_MAX, speed * FLICK_S));
  let to = Math.max(aim - PAN_MAX, Math.min(aim + PAN_MAX, Math.round(turn + flick)));
  const onward = to < aim ? -1 : 1;
  for (let steps = 0; blocked[frontAt(to)] && steps < blocked.length; steps++) to += onward;
  return to;
}

/** How far to turn from `turn` to bring `index` to the front: the nearer way round. */
export function turnsTo(index: number, turn: number): number {
  "worklet";
  const u = placesBehind(index, Math.round(turn));
  return u === BEHIND ? -1 : u;
}

/**
 * A card `u` places behind the front one. Below zero it is the front card on its way round to the
 * back, which it reaches at -1.
 */
export function cardPose({ places, arc }: Pick<CardField, "places" | "arc">, u: number): CardPose {
  "worklet";
  if (u >= 0) {
    const i = Math.min(BEHIND - 1, Math.floor(u));
    const f = u - i;
    const a = places[i];
    const b = places[i + 1];
    const e = i === 0 ? smooth(f) * 0.55 + f * 0.45 : f;
    const side = mix(a.side, b.side, smooth(f));
    return {
      x: mix(a.x, b.x, e),
      y: mix(a.y, b.y, e),
      scale: mix(a.scale, b.scale, e),
      rx: mix(a.rx, b.rx, e),
      ry: mix(a.ry, b.ry, e),
      rz: mix(a.rz, b.rz, e),
      dim: mix(DIM[i], DIM[i + 1], f),
      side,
      waiting: clamp01(side / places[BEHIND].side),
      name: clamp01(u * 2.6 - 1.3),
      depth: -u,
    };
  }
  const t = -u;
  const e = smooth(t);
  const swing = Math.sin(Math.PI * Math.pow(t, 0.82));
  const a = places[0];
  const b = places[BEHIND];
  return {
    x: mix(a.x, b.x, e) + arc.x * swing * (1 - t * 0.35),
    y: mix(a.y, b.y, e) + arc.y * swing,
    scale: mix(a.scale, b.scale, e) - 0.1 * swing,
    rx: mix(a.rx, b.rx, e),
    ry: mix(a.ry, b.ry, e) + arc.ry * swing,
    rz: mix(a.rz, b.rz, e) - 7 * swing,
    dim: DIM[BEHIND] * smooth(t * 1.25),
    side: b.side * e,
    waiting: e,
    name: clamp01(t * 4 - 3),
    depth: -3.4 * smooth(t * 1.7),
  };
}

/** The player's own face among the links, by its middle. */
export function ownFace({ landscape, links }: HomeLayout): { x: number; y: number; w: number } {
  return landscape ? { x: links.x + OWN_FACE.lying / 2, y: links.y + links.h / 2, w: OWN_FACE.lying } : { x: links.x + links.w / 8, y: links.y + OWN_FACE.upright / 2, w: OWN_FACE.upright };
}
const OWN_FACE = { lying: 30, upright: 24 };
