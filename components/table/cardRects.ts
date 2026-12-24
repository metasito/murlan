// Every card on the table as the felt sees it: one rectangle per drawn card, in the lamp's design
// space (lampRig.ts `DESIGN`), written on the UI thread by whichever view draws the card.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { stretched, type HandStretch, type HeldFan } from "../fanGeometry.ts";

/**
 * `x`/`y`: the centre in the felt's design space (874 × 402), window point / `Felt.sx` and `/ Felt.sy`.
 * `w`/`h`: the card's own width and height, along its own axes, over the table's one card scale
 * `Felt.s` — the same factor on both, so a turned card keeps its shape; window points are `w × s`.
 * `rot` in degrees, clockwise on screen. `lift`, `glow` and `seen` run 0 to 1; `seen` is the share
 * of the card's width inside the window that clips it (a scrolled hand), 1 everywhere else.
 * `shadow`: where its shadow is drawn while that is not where the card is — a landed card's, at rest under its wobble.
 */
export interface CardRect { x: number; y: number; w: number; h: number; rot: number; back: boolean; lift: number; glow: number; seen: number; shadow?: Pick<CardRect, "x" | "y" | "w" | "h" | "rot"> }

/** Keyed `<scope>:<card>`: one entry per card drawn this frame. */
export type CardRects = Record<string, CardRect>;

export const CARD_SCOPES = ["hand", "fan", "pile", "deal", "leg"] as const;
export type CardScope = (typeof CARD_SCOPES)[number];

/** The scope a card's rect key is published under, its prefix before the first `:`. */
export function scopeOf(rectKey: string): CardScope {
  return rectKey.split(":")[0] as CardScope;
}

export interface Point { x: number; y: number }

/** The window's map onto the felt, and the two points the table's own motion turns about. */
export interface Felt { sx: number; sy: number; s: number; kickAt: Point; shakeAt: Point }

/** The kick (translate, then scale about `kickAt`) and inside it the shake (translate, then rotate about `shakeAt`). */
export interface TableMotion { kx: number; ky: number; ks: number; shx: number; shy: number; shr: number }
export const TABLE_AT_REST: TableMotion = { kx: 0, ky: 0, ks: 1, shx: 0, shy: 0, shr: 0 };

/** A card as laid out inside the shaken table, in window points: its centre, its box after every scale, its turn. */
export interface DrawnCard {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
  back: boolean;
  lift: number;
  glow: number;
  seen?: number;
  /** Held off the felt, so it throws no contact shadow. */
  aloft?: boolean;
}

const NO_SHADOW = { x: 0, y: 0, w: 0, h: 0, rot: 0 };

function turned(x: number, y: number, deg: number): Point {
  "worklet";
  const r = (deg * Math.PI) / 180;
  return { x: x * Math.cos(r) - y * Math.sin(r), y: x * Math.sin(r) + y * Math.cos(r) };
}

const unit = (v: number) => {
  "worklet";
  return Math.min(1, Math.max(0, v));
};

export function designRect(d: DrawnCard, felt: Felt, m: TableMotion): CardRect {
  "worklet";
  const shaken = turned(d.cx - felt.shakeAt.x, d.cy - felt.shakeAt.y, m.shr);
  const x = felt.kickAt.x + m.kx + m.ks * (felt.shakeAt.x + m.shx + shaken.x - felt.kickAt.x);
  const y = felt.kickAt.y + m.ky + m.ks * (felt.shakeAt.y + m.shy + shaken.y - felt.kickAt.y);
  const k = m.ks / felt.s;
  return {
    x: x / felt.sx,
    y: y / felt.sy,
    w: d.w * k,
    h: d.h * k,
    rot: d.rot + m.shr,
    back: d.back,
    lift: unit(d.lift),
    glow: unit(d.glow),
    seen: unit(d.seen ?? 1),
    ...(d.aloft && { shadow: NO_SHADOW }),
  };
}

export function sameRect(a: CardRect | undefined, b: CardRect | null): boolean {
  "worklet";
  if (!a || !b) return !a && !b;
  const [s, t] = [a.shadow, b.shadow];
  const sameShadow = !s || !t ? !s && !t : s.x === t.x && s.y === t.y && s.w === t.w && s.h === t.h && s.rot === t.rot;
  return sameShadow && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.rot === b.rot && a.back === b.back && a.lift === b.lift && a.glow === b.glow && a.seen === b.seen;
}

/** The row's pan as drawn: a pan past the overhang moves nothing. */
export function panShown(pan: number, limit: number): number {
  "worklet";
  return Math.min(Math.max(pan, -limit), limit);
}

/** Where a hand row sits, in window points at rest, and the window a scrolled row shows through (null: none). */
export interface HandPlace { x: number; y: number; clip: { x: number; w: number } | null }

export function handCard(
  row: HandPlace,
  card: { left: number; bottom: number; w: number; h: number; /** How much longer than its face its stock runs, away from the middle it turns about. */ tail: number; tx: number; ty: number; rot: number; scale: number; back: boolean; lift: number; glow: number },
  pan: number
): DrawnCard {
  "worklet";
  const stock = turned(0, (card.tail / 2) * card.scale, card.rot);
  const cx = row.x + card.left + card.w / 2 + card.tx - pan + stock.x;
  const w = card.w * card.scale;
  const clip = row.clip;
  const seen = clip ? (Math.min(cx + w / 2, clip.x + clip.w) - Math.max(cx - w / 2, clip.x)) / w : 1;
  return {
    cx,
    cy: row.y - card.bottom - card.h / 2 + card.ty + stock.y,
    w,
    h: (card.h + card.tail) * card.scale,
    rot: card.rot,
    back: card.back,
    lift: card.lift,
    glow: card.glow,
    seen,
  };
}

/** The group's transform list `translate, scale, translateY(drop), rotate`, about the pile's centre. */
export interface GroupPose { tx: number; ty: number; scale: number; drop: number; rot: number }
/** The wobble's `scale, rotate`, about the same point. */
export interface WobblePose { scale: number; rot: number }

export function pileCard(
  pile: Point,
  group: GroupPose,
  wobble: WobblePose,
  card: { slotX: number; slotY: number; x: number; y: number; rot: number; scale: number; liftY: number; w: number; h: number; lift: number; glow: number }
): DrawnCard {
  "worklet";
  const up = turned(0, card.liftY * card.scale, card.rot);
  const own = turned(card.slotX + card.x + up.x, card.slotY + card.y + up.y, wobble.rot);
  const inGroup = turned(own.x * wobble.scale, own.y * wobble.scale, group.rot);
  const k = group.scale * wobble.scale * card.scale;
  return {
    cx: pile.x + group.tx + group.scale * inGroup.x,
    cy: pile.y + group.ty + group.scale * (group.drop + inGroup.y),
    w: card.w * k,
    h: card.h * k,
    rot: group.rot + wobble.rot + card.rot,
    back: false,
    lift: card.lift,
    glow: card.glow,
  };
}

export function dealBack(pile: Point, at: { dx: number; dy: number; rot: number; scale: number }, w: number, h: number): DrawnCard {
  "worklet";
  return { cx: pile.x + at.dx, cy: pile.y + at.dy, w: w * at.scale, h: h * at.scale, rot: at.rot, back: true, lift: 0, glow: 0 };
}

/** `w`/`h` are whichever side the flier shows. */
export function legCard(pile: Point, pose: { x: number; y: number; rot: number; scale: number; flip: number; face: boolean }, w: number, h: number): DrawnCard {
  "worklet";
  return { cx: pile.x + pose.x, cy: pile.y + pose.y, w: w * pose.scale * Math.abs(pose.flip), h: h * pose.scale, rot: pose.rot, back: !pose.face, lift: 0, glow: 0 };
}

/**
 * A seat's hand of backs as the felt's shadow pass sees them (`HeldHand`), each from its four corners
 * about the hand's `grip`, drawn where `stretch` puts them: the middle of them, and the span and turn between its opposite edges' middles.
 */
export function fanBacks(grip: Point, backs: readonly Pick<HeldFan["backs"][number], "corners">[], stretch: HandStretch, aloft = false): DrawnCard[] {
  "worklet";
  return backs.map(({ corners }) => {
    const [a, b, c, d] = corners.map((corner) => stretched(corner, stretch));
    const mid = (p: [number, number], q: [number, number]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const [left, right, top, bottom] = [mid(a, d), mid(b, c), mid(a, b), mid(d, c)];
    return {
      cx: grip.x + (a[0] + b[0] + c[0] + d[0]) / 4,
      cy: grip.y + (a[1] + b[1] + c[1] + d[1]) / 4,
      w: Math.hypot(right[0] - left[0], right[1] - left[1]),
      h: Math.hypot(bottom[0] - top[0], bottom[1] - top[1]),
      rot: (Math.atan2(right[1] - left[1], right[0] - left[0]) * 180) / Math.PI,
      back: true,
      lift: 0,
      glow: 0,
      aloft,
    };
  });
}
