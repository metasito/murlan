// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Rect } from "../tableLayout.ts";

/** The drawn rim's width and corner, and its cloth's inset, in the picture's own units (components/table/tablePicture.tsx). */
export const RIM_ART = { rimW: 576, corner: 102, rim: 14 };

/** The cloth inside its rim, in the window, with the corner of its top two. */
export function clothOf(rim: Rect): Rect & { corner: number } {
  const unit = rim.w / RIM_ART.rimW;
  const inset = RIM_ART.rim * unit;
  return { x: rim.x + inset, y: rim.y + inset, w: rim.w - 2 * inset, h: rim.h - inset, corner: (RIM_ART.corner - RIM_ART.rim) * unit };
}

/** How far past the carved suit its light runs out, in the picture's units. */
export const SUIT_GLOW = 20;
/** How many pixels of the lit groove's picture lie on one unit: it is drawn large, and with an edge. */
export const GROOVE_PIXELS = 2;
