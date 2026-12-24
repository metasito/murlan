// Pure geometry of a card face, kept out of CardView.tsx so `node --test` can
// load it — docs/agents/checks.md, "Node's TypeScript loader".
//
// Everything is expressed as a fraction of the card's own width or height, so
// one set of numbers serves both card sizes.

import type { Rank, Suit } from "@/lib/game/gameEngine";
import { TABLE_FONT_SCALE_MAX, TOUCH_TARGET_MIN } from "../lib/tokens.ts";
import { RANK_GLYPHS } from "./rankGlyphs.generated.ts";

// ─── Scale ──────────────────────────────────────────────────────────────────
//
// One scale factor for every card and touch target on the table, derived from
// the device's short edge — no breakpoints, no tablet branch. 390 is the
// short edge the base sizes below are authored at (an iPhone-standard
// viewport); an SE runs ~0.82, a 17 Pro Max ~1.13.
const BASE_SHORT_EDGE = 390;
/** Where the table stops growing: a maximized window on a 1440p monitor still fills. */
const MAX_SHORT_EDGE = 1440;
/** The squarest window the table is scaled for by its height; a squarer one (a 4:3 iPad, an unfolded phone) is scaled by its width, or a full hand would not fit between the keys. */
const MIN_ASPECT = 1.5;

export function cardScale(shortEdge: number): number {
  return Math.min(shortEdge, MAX_SHORT_EDGE) / BASE_SHORT_EDGE;
}

/**
 * The window's own short edge, never that minus the safe-area insets: the rail absorbs the cutout
 * and the hand zone carries the home indicator, and taking the insets off here instead shrinks the
 * cards on a device only, away from the web table at the same size.
 */
export function tableScale(viewport: { width: number; height: number }): number {
  const { width, height } = viewport;
  return cardScale(Math.min(width, height, Math.max(width, height) / MIN_ASPECT));
}

/** The short edge a table at `scale` is drawn for: past the cap, less than the window's own. */
export function drawnShortEdge(scale: number): number {
  return BASE_SHORT_EDGE * scale;
}

// The window width one unit of scale needs to seat the turn pill, the top seat and the score pill in one row.
// Scale follows the short edge, so this only bites below an aspect of 690/390 (about 1.77): a 16:9
// phone is wide enough, a squarer tablet is not.
const CHIP_ROW_WIDTH_PER_SCALE = 690;

/** The scale of the top-row chips: the table's, held to what the window's width can seat in one row. */
export function chipScale(scale: number, width: number): number {
  return Math.min(scale, width / CHIP_ROW_WIDTH_PER_SCALE);
}

const TABLE_TEXT_MIN = 10;

export function tableFontSize(base: number, scale: number): number {
  return Math.max(base * scale, TABLE_TEXT_MIN);
}

// A key is a fixed box, so at the OS text cap its label gives back a quarter of its tracking to keep a margin.
const TRACKING_KEPT_AT_FONT_CAP = 0.75;

/** The tracking of a key's label, tightened once the OS text setting has reached the table's cap. */
export function keyLabelTracking(tracking: number, osFontScale: number): number {
  return osFontScale >= TABLE_FONT_SCALE_MAX ? tracking * TRACKING_KEPT_AT_FONT_CAP : tracking;
}

// A card face (lying on the felt or standing in a hand) at scale 1.
const FACE_W = 64;
const FACE_H = 90;
// A card back at scale 1, in its picture's own proportions.
const BACK_W = 35;
const BACK_H = 49;

export const CARD_W = (s: number) => FACE_W * s;
export const CARD_H = (s: number) => FACE_H * s;
export const CARD_BACK_W = (s: number) => BACK_W * s;
export const CARD_BACK_H = (s: number) => BACK_H * s;

/** Multipliers on the table's own scale, by where the card is drawn. */
export const FIELD_SCALE = 1.0;
export const HAND_SCALE = 1.08;
/** …and while the turn is the viewer's own, when the hand is held up to be read. */
export const HAND_SCALE_ON_TURN = 1.2;
/** What the hand's width share is multiplied by at that size, so the fan opens with it. */
export const HAND_NEAR_RATIO = HAND_SCALE_ON_TURN / HAND_SCALE;
export const BACK_SCALE = 0.8;

/**
 * A hand card as the row draws it: `scale` and the box CardView paints at it (a spectated hand
 * paints backs, their own aspect), the share of the row's room it aims at, and `restH`, the resting
 * face's height, which the hand zone stands on whatever the turn.
 */
export interface HandCardSize {
  scale: number;
  w: number;
  h: number;
  reach: number;
  restH: number;
  /** How much lower the hand stands off the viewer's turn: it comes forward when the turn does. */
  drop: number;
}

const HAND_DROP = 8;

export function handCardSize(tableScale: number, onTurn: boolean, faceDown: boolean): HandCardSize {
  const scale = tableScale * (onTurn ? HAND_SCALE_ON_TURN : HAND_SCALE);
  return {
    scale,
    w: faceDown ? CARD_BACK_W(scale) : CARD_W(scale),
    h: faceDown ? CARD_BACK_H(scale) : CARD_H(scale),
    reach: onTurn ? HAND_NEAR_RATIO : 1,
    restH: CARD_H(tableScale * HAND_SCALE),
    drop: onTurn ? 0 : HAND_DROP * tableScale,
  };
}

// ─── Card stock ─────────────────────────────────────────────────────────────
//
// A card is a physical object, not a flat swatch: a corner cut and a hairline edge. Values below are authored at 2x table scale,
// like the rest of the card, and halved here to land at scale 1.

const CARD_RADIUS_RATIO = 0.09;
export function cardRadius(w: number): number {
  return w * CARD_RADIUS_RATIO;
}

// ─── Card back stock ────────────────────────────────────────────────────────
//
// The back's own corner radius is `cardRadius` above, fed the back's own
// width — CARD_BACK_W/H is a different aspect ratio than the face, so the
// ratio has to derive from that width rather than reuse the face's radius.

/**
 * The card back's 45 degree lattice, as one SVG path. A fine line reads as
 * texture at any size where a dot grid reads as blobs, because a line keeps
 * its identity when it falls below a pixel and a dot does not.
 */
const latticeCache = new Map<string, string>();
export function getLattice(w: number, h: number, spacing: number): string {
  const key = `${w}x${h}x${spacing}`;
  let d = latticeCache.get(key);
  if (!d) {
    const span = w + h;
    const parts: string[] = [];
    for (let i = -h; i < span; i += spacing) {
      parts.push(`M${i},0 L${i + h},${h}`);
      parts.push(`M${i},${h} L${i + h},0`);
    }
    d = parts.join(" ");
    latticeCache.set(key, d);
  }
  return d;
}

/**
 * A touch target's floor is physical size — never `TOUCH_TARGET_MIN * s`.
 * The control rail's knobs are sized by it (`knobSize`, components/
 * GameTable.tsx), pinned by tests/ui-rules/touchTargets.test.ts.
 */
export function physicalTouchTarget(s: number): number {
  return Math.max(TOUCH_TARGET_MIN, TOUCH_TARGET_MIN * s);
}

// ─── Index column ─────────────────────────────────────────────────────────────
//
// The rank stands at the top left with its suit under it, once: a card in a hand is read off its left strip.

/** Centre of the index column, a share of the card's width. */
export const INDEX_X = 0.165;
/** The strip of a card, from its left edge, that shows its whole index: 10, the widest rank, and its air. */
export const INDEX_W = 0.295;
const RANK = { y: 0.155, size: 0.229 };
export const INDEX_SUIT_Y = 0.371;
export const INDEX_SUIT_SIZE = 0.134;

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function rankMark(w: number, h: number): PlacedPip {
  return { x: w * INDEX_X, y: h * RANK.y, size: h * RANK.size, flipped: false };
}

/** Pixel box the index occupies: the rank's outline and the suit under it. */
export function indexBox(rank: string, w: number, h: number): Box {
  const mark = rankMark(w, h);
  const half = Math.max((RANK_GLYPHS[rank].across * mark.size) / 10, h * INDEX_SUIT_SIZE) / 2;
  return { left: mark.x - half, right: mark.x + half, top: mark.y - mark.size / 2, bottom: h * (INDEX_SUIT_Y + INDEX_SUIT_SIZE / 2) };
}

// ─── Pip field ────────────────────────────────────────────────────────────────
//
// Three columns to the right of the index column. The left column must clear
// the index entirely: a pip drawn over the rank character is the defect this
// geometry exists to prevent.

const PIP_COL = { left: 0.467, centre: 0.64, right: 0.813 } as const;
const PIP_TOP = 0.168;
const PIP_BOTTOM = 0.832;
const PIP_SIZE = 0.1;    // of card height
const ACE = { y: 0.527, size: 0.343 };

type PipColumn = keyof typeof PIP_COL;
export interface PipSpot {
  col: PipColumn;
  /** 0 = top row of the pip field, 1 = bottom row. */
  row: number;
}

// The traditional pip grids. Anything below the halfway line prints upside
// down, exactly as it does on a real card, so the card reads the same from
// either end.
const THIRD = 1 / 3;
export const PIP_LAYOUTS: Record<string, PipSpot[]> = {
  "2": [{ col: "centre", row: 0 }, { col: "centre", row: 1 }],
  "3": [{ col: "centre", row: 0 }, { col: "centre", row: 0.5 }, { col: "centre", row: 1 }],
  "4": [
    { col: "left", row: 0 }, { col: "right", row: 0 },
    { col: "left", row: 1 }, { col: "right", row: 1 },
  ],
  "5": [
    { col: "left", row: 0 }, { col: "right", row: 0 },
    { col: "centre", row: 0.5 },
    { col: "left", row: 1 }, { col: "right", row: 1 },
  ],
  "6": [
    { col: "left", row: 0 }, { col: "right", row: 0 },
    { col: "left", row: 0.5 }, { col: "right", row: 0.5 },
    { col: "left", row: 1 }, { col: "right", row: 1 },
  ],
  "7": [
    { col: "left", row: 0 }, { col: "right", row: 0 },
    { col: "centre", row: 0.25 },
    { col: "left", row: 0.5 }, { col: "right", row: 0.5 },
    { col: "left", row: 1 }, { col: "right", row: 1 },
  ],
  "8": [
    { col: "left", row: 0 }, { col: "right", row: 0 },
    { col: "centre", row: 0.25 },
    { col: "left", row: 0.5 }, { col: "right", row: 0.5 },
    { col: "centre", row: 0.75 },
    { col: "left", row: 1 }, { col: "right", row: 1 },
  ],
  "9": [
    { col: "left", row: 0 }, { col: "right", row: 0 },
    { col: "left", row: THIRD }, { col: "right", row: THIRD },
    { col: "centre", row: 0.5 },
    { col: "left", row: 2 * THIRD }, { col: "right", row: 2 * THIRD },
    { col: "left", row: 1 }, { col: "right", row: 1 },
  ],
  "10": [
    { col: "left", row: 0 }, { col: "right", row: 0 },
    { col: "centre", row: 1 / 6 },
    { col: "left", row: THIRD }, { col: "right", row: THIRD },
    { col: "left", row: 2 * THIRD }, { col: "right", row: 2 * THIRD },
    { col: "centre", row: 5 / 6 },
    { col: "left", row: 1 }, { col: "right", row: 1 },
  ],
};

export const COURT_RANKS = new Set(["J", "Q", "K"]);

/**
 * Where the court figure stands, in its frame, as shares of the card: beside the index. The art is the source card's own
 * frame (`FRAME`, scripts/build-court-art.mjs), whose proportions these are.
 */
export const COURT_ART_BOX = { x0: 0.333, x1: 0.957, y0: 0.1375, y1: 0.861 } as const;

export function courtArtRect(w: number, h: number) {
  return {
    left: w * COURT_ART_BOX.x0,
    top: h * COURT_ART_BOX.y0,
    width: w * (COURT_ART_BOX.x1 - COURT_ART_BOX.x0),
    height: h * (COURT_ART_BOX.y1 - COURT_ART_BOX.y0),
  };
}

// The Joker's index is its word reading down the column, with the filled or open star below it.
// Its art is the brand's hat (assets/images/cards/README.md).
export const JOKER_INDEX = "JOKER";
const JOKER = { cap: 0.118, top: 0.055, star: 0.08, artW: 0.6, artX: 0.645 };
const JOKER_ART_ASPECT = 360 / 260;

export function jokerIndex(w: number, h: number) {
  const size = h * JOKER.cap;
  const reads = (RANK_GLYPHS[JOKER_INDEX].across * size) / 10;
  const starSize = h * JOKER.star;
  const word: PlacedPip = { x: w * INDEX_X, y: h * JOKER.top + reads / 2, size, flipped: false };
  return { word, starSize, starY: h * JOKER.top + reads + starSize };
}

export function jokerArtRect(w: number, h: number) {
  const width = w * JOKER.artW;
  const height = width / JOKER_ART_ASPECT;
  return { left: w * JOKER.artX - width / 2, top: (h - height) / 2, width, height };
}

/** Ranks drawn as a pip field. Aces and courts are drawn differently. */
export const PIP_RANKS = Object.keys(PIP_LAYOUTS);

export interface PlacedPip {
  x: number;
  y: number;
  size: number;
  flipped: boolean;
}

/** Where every pip of a rank lands, in pixels, for a card of this size. */
export function placedPips(rank: Rank | string, w: number, h: number): PlacedPip[] {
  const spots = PIP_LAYOUTS[rank] ?? [];
  const size = h * PIP_SIZE;
  return spots.map((spot) => ({
    x: w * PIP_COL[spot.col],
    y: h * (PIP_TOP + spot.row * (PIP_BOTTOM - PIP_TOP)),
    size,
    flipped: spot.row > 0.5,
  }));
}

/** The suit marks a court's art leaves room for, in its frame's two corners: drawn, so they take the deck's own colours. */
const COURT_PIP = { x: 0.11, y: 0.092, size: 0.14 };

/** Every suit mark on a face: the index's, then a compact face's one mark, the ace's, a court's two or the pip field. */
export function faceMarks(rank: Rank | string, w: number, h: number, compact: boolean): PlacedPip[] {
  const index = { x: w * INDEX_X, y: h * INDEX_SUIT_Y, size: h * INDEX_SUIT_SIZE, flipped: false };
  if (compact) return [index, { x: w * 0.64, y: h * 0.68, size: h * 0.3, flipped: false }];
  if (COURT_RANKS.has(rank)) {
    const { x0, x1, y0, y1 } = COURT_ART_BOX;
    const size = h * COURT_PIP.size;
    return [index, { x: w * (x0 + COURT_PIP.x), y: h * (y0 + COURT_PIP.y), size, flipped: false }, { x: w * (x1 - COURT_PIP.x), y: h * (y1 - COURT_PIP.y), size, flipped: true }];
  }
  if (rank === "A") return [index, { x: w * PIP_COL.centre, y: h * ACE.y, size: h * ACE.size, flipped: false }];
  return [index, ...placedPips(rank, w, h)];
}

/** Each suit's glyph, 10 units across, centred on the origin. Clubs' lobes wind the same way as its stem, so one nonzero fill joins them. */
export const SUIT_GLYPHS: Record<Suit, string> = {
  hearts:
    "M0,4.7 C-1.7,2.5 -4.7,0.5 -4.7,-1.8 C-4.7,-3.8 -3.3,-4.8 -2.1,-4.8 " +
    "C-0.9,-4.8 -0.2,-3.9 0,-3.1 C0.2,-3.9 0.9,-4.8 2.1,-4.8 " +
    "C3.3,-4.8 4.7,-3.8 4.7,-1.8 C4.7,0.5 1.7,2.5 0,4.7 Z",
  diamonds: "M0,-4.9 L3.5,0 L0,4.9 L-3.5,0 Z",
  spades:
    "M0,-4.9 C-0.6,-3.6 -4.6,-0.6 -4.6,1.6 C-4.6,3.2 -3.4,4.0 -2.4,4.0 " +
    "C-1.4,4.0 -0.7,3.5 -0.3,2.8 C-0.5,3.9 -1.3,4.6 -2.2,5.0 L2.2,5.0 " +
    "C1.3,4.6 0.5,3.9 0.3,2.8 C0.7,3.5 1.4,4.0 2.4,4.0 C3.4,4.0 4.6,3.2 4.6,1.6 " +
    "C4.6,-0.6 0.6,-3.6 0,-4.9 Z",
  clubs:
    "M-2.3,-2.5 A2.3,2.3 0 1 1 2.3,-2.5 A2.3,2.3 0 1 1 -2.3,-2.5 Z " +
    "M-5,1.2 A2.3,2.3 0 1 1 -0.4,1.2 A2.3,2.3 0 1 1 -5,1.2 Z " +
    "M0.4,1.2 A2.3,2.3 0 1 1 5,1.2 A2.3,2.3 0 1 1 0.4,1.2 Z " +
    "M-2.2,5.0 C-0.9,4.1 -0.4,2.9 -0.3,1.4 L0.3,1.4 C0.4,2.9 0.9,4.1 2.2,5.0 Z",
};

const px = (v: number) => String(Math.round(v * 100) / 100);

function placeGlyph(glyph: string, mark: PlacedPip): string {
  const k = (mark.size / 10) * (mark.flipped ? -1 : 1);
  const at = (x: number, y: number) => `${px(mark.x + k * x)},${px(mark.y + k * y)}`;
  return glyph.replace(/([MLQCA])([^MLQCAZ]*)/g, (_, cmd: string, args: string) => {
    const n = args.trim().split(/[\s,]+/).map(Number);
    if (cmd === "A") return `A${px(Math.abs(k) * n[0])},${px(Math.abs(k) * n[1])} ${n[2]} ${n[3]} ${n[4]} ${at(n[5], n[6])} `;
    const points: string[] = [];
    for (let i = 0; i < n.length; i += 2) points.push(at(n[i], n[i + 1]));
    return `${cmd}${points.join(" ")} `;
  });
}

/** A rank's outline over its suit, or the Joker's word down the column. */
export function rankPath(rank: string, w: number, h: number): string {
  return placeGlyph(RANK_GLYPHS[rank].d, rankMark(w, h));
}

export function jokerPath(w: number, h: number): string {
  return placeGlyph(RANK_GLYPHS[JOKER_INDEX].d, jokerIndex(w, h).word);
}

/** The marks as one path: each SVG element is a native view, and a ten of clubs drew sixty of them. */
export function suitMarksPath(suit: Suit, marks: readonly PlacedPip[]): string {
  return marks.map((m) => placeGlyph(SUIT_GLYPHS[suit], m)).join(" ");
}

export function pipBox(pip: PlacedPip): Box {
  const half = pip.size / 2;
  return { left: pip.x - half, right: pip.x + half, top: pip.y - half, bottom: pip.y + half };
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Baked art stretched over its card. Both platforms size a static image to its asset unless the style names a size, and that beats `absoluteFill`'s insets. */
export const ART_FILL = { position: "absolute", left: 0, top: 0, width: "100%", height: "100%" } as const;
