// The felt's shadow pass (#1260): every table card's shadow, drawn from the card registry.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { CardGlow, CardShadow, Layer } from "../../lib/tokens.ts";
import { cardRadius } from "../cardFaceModel.ts";
import type { CardRect, CardRects, Felt, Point } from "./cardRects.ts";
import { LIGHT_ABOVE, type Pool } from "./lampRig.ts";
import type { PlayRole } from "./trick.ts";

export type ShadowKind = "face" | "back" | "fan";
/** One path each; the cast is every face and back, a seat fan's backs cast nothing (`.bk`). */
export const SHADOW_PATHS = ["cast", "face", "back", "fan"] as const;
export type ShadowPath = (typeof SHADOW_PATHS)[number];

export function shadowKind(key: string, rect: Pick<CardRect, "back">): ShadowKind {
  "worklet";
  if (key.startsWith("fan:")) return "fan";
  return rect.back ? "back" : "face";
}

/**
 * The contact a table card of `kind` draws in its own view, on the felt and on the cards under it alike, where
 * `boxShadow` says the platform draws a view's outset `boxShadow`; null where the felt's path of that kind does.
 */
export function viewContact(kind: ShadowKind, boxShadow: boolean): "face" | "back" | null {
  "worklet";
  return boxShadow && kind !== "fan" ? kind : null;
}

/** The contact paths the felt draws: those whose cards do not draw their own. */
export function feltContactPaths(boxShadow: boolean): ShadowPath[] {
  return (["face", "back", "fan"] as const).filter((kind) => viewContact(kind, boxShadow) === null);
}

/**
 * Where a view drawn at `rect` moves its contact so that it lies at the rest pose `rect.shadow`, in the view's own
 * points (`w` wide, turned and scaled about its centre); null where the card's shadow is where the card is.
 */
export function contactPose(rect: CardRect | undefined, felt: Pick<Felt, "sx" | "sy" | "s">, w: number): { x: number; y: number; rot: number; scale: number } | null {
  "worklet";
  const to = rect?.shadow;
  if (!rect || !to) return null;
  const k = (rect.w * felt.s) / w;
  const dx = (to.x - rect.x) * felt.sx;
  const dy = (to.y - rect.y) * felt.sy;
  const r = (-rect.rot * Math.PI) / 180;
  return { x: (dx * Math.cos(r) - dy * Math.sin(r)) / k, y: (dx * Math.sin(r) + dy * Math.cos(r)) / k, rot: to.rot - rect.rot, scale: to.w / rect.w };
}

export function inPath(path: ShadowPath, kind: ShadowKind): boolean {
  "worklet";
  return path === "cast" ? kind !== "fan" : path === kind;
}

/** `--shx`/`--shy` in design points at card scale 1, from the pile and the light point in design points. */
export function castOffset(pile: Point, light: Point): Point {
  "worklet";
  return { x: (pile.x - light.x) / CardShadow.fall.x, y: CardShadow.fall.drop + (pile.y - light.y) / CardShadow.fall.y };
}

/** The web fallback's still cast in window points, the light where the lamp is headed. */
export function restingCast(pile: Point, pool: Pool, felt: Pick<Felt, "sx" | "sy" | "s">): Point {
  const o = castOffset({ x: pile.x / felt.sx, y: pile.y / felt.sy }, { x: pool[0], y: pool[1] - LIGHT_ABOVE });
  return { x: o.x * felt.s, y: o.y * felt.s };
}

/** CSS's blur is twice the Gaussian's sigma, which Skia takes; `s` the card scale. */
export function shadowPaint(path: ShadowPath, s: number): { sigma: number; alpha: number } {
  "worklet";
  if (path === "cast") return { sigma: (CardShadow.cast.blur / 2) * s, alpha: CardShadow.cast.alpha };
  return { sigma: (CardShadow.contact.blur / 2) * s, alpha: CardShadow.alpha[path] };
}

/** A path's offset from its cards in design points at card scale 1; `pile` and `light` in design points. */
export function shadowFall(path: ShadowPath, pile: Point, light: Point): Point {
  "worklet";
  return path === "cast" ? castOffset(pile, light) : { x: 0, y: CardShadow.contact.y };
}

export type ShadowTransform = [{ scaleX: number }, { scaleY: number }, { translateX: number }, { translateY: number }];

/** Inside the felt's design-space group: back to window points, where the outlines are, then the fall at card scale. */
export function shadowTransform(fall: Point, felt: Pick<Felt, "sx" | "sy" | "s">): ShadowTransform {
  "worklet";
  return [{ scaleX: 1 / felt.sx }, { scaleY: 1 / felt.sy }, { translateX: fall.x * felt.s }, { translateY: fall.y * felt.s }];
}

const CORNER = cardRadius(1);

/** A card's rounded box in window points: centre, half width `a`, half height `b`, corner `k`, turn `t` in radians. */
export interface Outline { x: number; y: number; a: number; b: number; k: number; t: number }

/** A card its row's window cuts keeps the part toward `midX`, that row's middle; null where it is hidden. */
export function cardOutline(r: CardRect, felt: Pick<Felt, "sx" | "sy" | "s">, midX: number): Outline | null {
  "worklet";
  if (r.seen <= 0 || r.w <= 0 || r.h <= 0) return null;
  const w = r.w * felt.s;
  const cx = r.x * felt.sx;
  const cy = r.y * felt.sy;
  const a = (w * r.seen) / 2;
  const b = (r.h * felt.s) / 2;
  const o = Math.sign(midX - cx) * (w / 2 - a);
  const t = (r.rot * Math.PI) / 180;
  return { x: cx + o * Math.cos(t), y: cy + o * Math.sin(t), a, b, k: Math.min(CORNER * w, a, b), t };
}

/** A deal or exchange flight: it changes size, or turns over, on every frame it moves. */
export function inFlight(key: string): boolean {
  "worklet";
  return key.startsWith("deal:") || key.startsWith("leg:");
}

export function shadowRect(r: CardRect): CardRect {
  "worklet";
  return r.shadow ? { ...r, ...r.shadow } : r;
}

/** Every field `cardOutline` reads of the card `key` at `r`. */
function cardShape(key: string, r: CardRect): string {
  "worklet";
  return `${key}:${r.x},${r.y},${r.w},${r.h},${r.rot},${r.back},${r.seen};`;
}

/** Every field a shadow path reads, per card: equal for two registries whose shadow paths are equal. */
export function shadowShape(rects: CardRects, keys: readonly string[] = Object.keys(rects)): string {
  "worklet";
  let shape = "";
  for (const key of keys) shape += cardShape(key, shadowRect(rects[key]));
  return shape;
}

/** Equal for two draws of `key`'s shadow on `path` that place it alike. */
export function shadowCardId(path: ShadowPath, rects: CardRects, felt: Pick<Felt, "sx" | "sy" | "s">, midX: number, key: string): string {
  "worklet";
  return `${path}|${felt.sx},${felt.sy},${felt.s},${midX}|${shadowShape(rects, [key])}`;
}

const ROLE_RANK: Record<PlayRole, number> = { buried: 0, beaten: 1, top: 2 };
const SWEPT_Z = Layer.sheet;

/** A pile play's `zIndex`: resting by its role, the sweep over the moments, a flight over the sweep. */
export function pileGroupZ(flying: boolean, sweep: boolean, role: PlayRole): number {
  return flying ? SWEPT_Z + ROLE_RANK.top + 1 : (sweep ? SWEPT_Z : Layer.table) + ROLE_RANK[role];
}

/** Every field `glowOutlines` reads, per glowing card; empty where none glows. */
export function glowShape(rects: CardRects): string {
  "worklet";
  let shape = "";
  for (const key of Object.keys(rects)) if (rects[key].glow > 0) shape += `${cardShape(key, rects[key])}${rects[key].glow};`;
  return shape;
}

/** Each glowing card's outline at its own strength, so one card fades while another stays lit; a glow stays on its card through a landing. */
export function glowOutlines(rects: CardRects, felt: Pick<Felt, "sx" | "sy" | "s">, midX: number): { key: string; outline: Outline; alpha: number }[] {
  "worklet";
  const lit: { key: string; outline: Outline; alpha: number }[] = [];
  for (const key of Object.keys(rects)) {
    const r = rects[key];
    const outline = r.glow > 0 ? cardOutline(r, felt, midX) : null;
    if (outline) lit.push({ key, outline, alpha: CardGlow.alpha * r.glow });
  }
  return lit;
}
