// The opening's one clock, in seconds, and what stands where at each moment of it. Lengths are in the
// logo's own units (components/openingArt.ts) unless a name says otherwise.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { HAT, SEAT } from "./openingArt.ts";

const HAT_IN = 0.78;
export const HAT_LANDS = 1.42;
const LIGHT_S = 0.55;
const SUITS_S = 0.85;
const SLIDE_S = 0.72;
/** The finished logo takes over from its pieces just before it leaves. */
const MERGE_S = 0.25;
const DARK = 0.8;

/** Where the clock starts, when home is handed over, and when the logo is home. */
export interface Cut {
  from: number;
  reveal: number;
  end: number;
}

const FLIGHT_S = 0.95;
/** The first launch builds the logo; every later one finds it built and drops the hat on it. */
export const WHOLE: Cut = { from: 0, reveal: 2.75, end: 2.75 + FLIGHT_S };
export const SHORT: Cut = { from: 0.62, reveal: 1.95, end: 1.95 + FLIGHT_S };

const clamp01 = (v: number) => {
  "worklet";
  return Math.min(1, Math.max(0, v));
};
const smooth = (v: number) => {
  "worklet";
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
/** 0 to 1, past it, and back. */
const spring = (t: number, hz: number, damping: number) => {
  "worklet";
  if (t <= 0) return 0;
  const w = 2 * Math.PI * hz;
  const d = w * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * w * t) * (Math.cos(d * t) + ((damping * w) / d) * Math.sin(d * t));
};
/** A jolt that dies away. */
const ring = (t: number, hz: number, decay: number) => {
  "worklet";
  return t > 0 ? Math.exp(-decay * t) * Math.sin(2 * Math.PI * hz * t) : 0;
};

/** Letter `i` of twelve as it is pressed in, then as the hat's weight runs through it. */
export function letterAt(i: number, t: number, built: boolean) {
  "worklet";
  const row = i % 6;
  const since = built ? 9 : t - (i < 6 ? 0.11 : 0.34) - 0.045 * row;
  const drop = 1 - clamp01(since / 0.11);
  const arrived = spring(since, 3, 0.46);
  const away = row + (i < 6 ? 0 : 1.2);
  const push = ring(t - HAT_LANDS - 0.045 * away, 3.6, 6.5) * (1.25 / (1 + 0.22 * away));
  const scaleY = (1 + 0.9 * drop) * (1 - 0.13 * push) * (0.72 + 0.28 * arrived);
  return {
    opacity: since <= 0 ? 0 : 1,
    scaleX: (1 + 0.9 * drop) * (1 + 0.05 * push) * (0.86 + 0.14 * arrived),
    scaleY,
    /** Down, in the letter's own heights: once it has landed it is squeezed from its foot. */
    sink: ((1 - scaleY) / 2) * (1 - drop),
    turn: drop * (i % 2 ? 7 : -7),
  };
}

export function plateAt(t: number, from: number) {
  "worklet";
  return { opacity: clamp01((t - from) * 7), rise: 150 * (1 - spring(t - from - 0.02, 2.2, 0.7)) };
}

/** The hat, tossed in from the lower left with one spin: its band's middle, and its turn in degrees. */
export function hatAt(t: number) {
  "worklet";
  if (t < HAT_LANDS) {
    const q = clamp01((t - HAT_IN) / (HAT_LANDS - HAT_IN));
    return {
      opacity: t > HAT_IN ? 1 : 0,
      x: SEAT.x - (SEAT.x + 1340) * Math.pow(1 - q, 1.35),
      y: SEAT.y - 43 + 1341 * (q - 0.82) * (q - 0.82),
      turn: 250 - 254 * q * (1.6 - 0.6 * q),
      stretch: 1.05,
    };
  }
  const w = ring(t - HAT_LANDS, 3.1, 5.2);
  return { opacity: 1, x: SEAT.x, y: SEAT.y, turn: -4 - 5.5 * w, stretch: 1 - 0.27 * w };
}

/** How dark the room is, and the flash at the hat's seat that lights it. */
export function lightAt(t: number, from: number) {
  "worklet";
  const since = t - HAT_LANDS;
  const on = clamp01(since / LIGHT_S);
  const dim = 1 - (1 - DARK) * clamp01((t - from) / 0.35);
  return {
    dark: dim * (1 - smooth(on)),
    flash: since > 0 ? 0.6 * Math.exp(-since * 5.5) : 0,
    spread: 0.25 + 0.75 * (1 - Math.pow(1 - on, 3)),
  };
}

/** The room slides in with its suit as the opening ends: how far it has still to come, of its width. */
export function roomAt(t: number, reveal: number) {
  "worklet";
  const q = smooth((t - reveal + SLIDE_S) / SLIDE_S);
  return { off: 0.45 * (1 - q), scale: 1.1 - 0.1 * q };
}

export interface Flying {
  /** In radians, and how far and how large in points of the design. */
  angle: number;
  reach: number;
  size: number;
}

export function suitAt({ angle, reach }: Flying, t: number) {
  "worklet";
  const q = (t - HAT_LANDS) / SUITS_S;
  if (q <= 0 || q >= 1) return { x: 0, y: 0, scale: 0, turn: 0 };
  const out = 1 - Math.pow(1 - q, 3);
  return {
    x: Math.cos(angle) * reach * out,
    y: Math.sin(angle) * reach * 0.62 * out + 60 * q * q,
    scale: 1 - q * q * q,
    turn: angle * 3 + (q * reach) / 45,
  };
}

/** The whole logo: the rock the hat's weight gives it, then its flight home, 0 to 1 and a little past. */
export function logoAt(t: number, reveal: number) {
  "worklet";
  const since = t - reveal;
  const rock = -1.5 * ring(t - HAT_LANDS, 3.6, 6);
  if (since <= 0) return { home: 0, turn: rock, dip: 0, finished: clamp01((t - reveal + MERGE_S) / MERGE_S) };
  const home = 1 - Math.exp(-6.2 * since) * (Math.cos(5.6 * since) + 1.1 * Math.sin(5.6 * since));
  const landed = clamp01((t - reveal) / FLIGHT_S);
  return {
    home: landed === 1 ? 1 : home,
    turn: 5 * Math.sin(Math.PI * clamp01(since / 0.55)),
    dip: 9 * Math.sin(Math.PI * clamp01(since / 0.5)),
    finished: 1,
  };
}

export const HAT_ORIGIN = [(HAT.pivot.x / HAT.w) * 100, (HAT.pivot.y / HAT.h) * 100] as const;
