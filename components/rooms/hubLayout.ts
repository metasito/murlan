// Where the two ways to a friend's table stand: two panels built alike, each with its title, its thing, a line under
// that, and its key below it. Side by side lying down, one over the other upright, and "or" between them.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Box } from "../homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { roomWindow, stageChrome, type Chrome, type Insets } from "./stageChrome.ts";

export interface HubPanel {
  panel: Box;
  /** Its title, its thing (places or code), and what is chosen or said under that. */
  head: Box;
  thing: Box;
  row: Box;
  /** Everything there is to press at its foot. */
  keys: Box;
}

export interface HubLayout extends Pick<Chrome, "k" | "back" | "title" | "landscape"> {
  create: HubPanel;
  join: HubPanel & { watch: Box; enter: Box };
  /** Of the first panel, and the room's own. */
  action: Box;
  or: Box;
}

/** The longest "or" with air on both sides. */
const OR_W = 62;
/** Watching is the lesser way on. */
const WATCH_W = 0.32;
/** The tallest thing on a panel, in panel widths: past it a large window leaves air instead. */
const THING_TALL = 0.52;

export function hubLayout(window: { width: number; height: number }, insets: Insets): HubLayout {
  const { stage, k, kv, x, span, back, title, landscape, first, last } = stageChrome(roomWindow(window), insets);
  const s = stage === "board" ? kv * 1.4 : kv;
  const pad = 12 * k;
  const keyH = Math.max(48, 56 * s);
  const rowH = Math.max(TOUCH_TARGET_MIN, 48 * s);
  const headH = 24 * Math.max(0.9, k);
  const apart = 10 * s;
  const panelOf = (px: number, y: number, w: number, h: number): HubPanel => {
    const inside = { x: px + pad, w: w - 2 * pad };
    const panel = { x: px, y, w, h: h - keyH - apart };
    const top = y + pad + headH;
    const foot = panel.y + panel.h - pad - rowH;
    const room = foot - top - 16 * s;
    const tall = Math.min(room, inside.w * THING_TALL);
    return {
      panel,
      head: { ...inside, y: y + pad, h: headH },
      thing: { ...inside, y: top + (foot - top - tall) / 2, h: tall },
      row: { ...inside, y: foot, h: rowH },
      keys: { x: px, y: y + h - keyH, w, h: keyH },
    };
  };
  const between = landscape ? Math.max(OR_W, 64 * k) : 30 * kv;
  const w = landscape ? (span - between) / 2 : span;
  const h = landscape ? last - first : (last - first - between) / 2;
  const create = panelOf(x, first, w, h);
  const join = panelOf(landscape ? x + w + between : x, landscape ? first : first + h + between, w, h);
  const small = w * WATCH_W;
  const gap = 12 * k;
  return {
    landscape, k, back, title, create, action: create.keys,
    or: landscape ? { x: x + w, y: first, w: between, h: create.panel.h } : { x, y: first + h, w, h: between },
    join: { ...join, watch: { ...join.keys, w: small }, enter: { ...join.keys, x: join.keys.x + small + gap, w: w - small - gap } },
  };
}
