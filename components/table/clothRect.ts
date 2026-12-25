// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Rect } from "../tableLayout.ts";

/** The drawn rim's width and corner, and its cloth's inset, in the picture's own units (components/table/tablePicture.tsx). */
export const RIM_ART = { rimW: 576, corner: 102, rim: 14 };
/** The whole picture's size, and in it the rim's left and top edges. */
export const TABLE_ART = { w: 1000, h: 880, rimX: 212, rimY: 128 };

/** The copies a table's picture is kept in: how many pixels lie on one of its units, and the piece of it each holds. */
export const CLOTH_COPIES = {
  whole: { px: 2, x: 0, y: 0, w: TABLE_ART.w, h: TABLE_ART.h },
  table: { px: 3, x: 60, y: 20, w: 880, h: 600 },
  tableLarge: { px: 4, x: 60, y: 20, w: 880, h: 600 },
  head: { px: 6, x: 280, y: 88, w: 440, h: 352 },
  tall: { px: 4, x: 280, y: 80, w: 440, h: 800 },
  headLarge: { px: 8, x: 280, y: 88, w: 440, h: 352 },
} as const;
export type ClothCopy = keyof typeof CLOTH_COPIES;
const SMALLEST_FIRST = Object.keys(CLOTH_COPIES) as ClothCopy[];

/** The copy to draw a table from whose rim is `rim`: of those that reach the window's edges, the smallest with a pixel for each of the screen's, or the sharpest. */
export function clothCopyFor(rim: Rect, window: { width: number; height: number }, density: number, kept: (id: ClothCopy) => boolean = () => true): ClothCopy {
  const unit = rim.w / RIM_ART.rimW;
  const seen = { left: TABLE_ART.rimX - rim.x / unit, top: TABLE_ART.rimY - rim.y / unit };
  const [right, foot] = [Math.min(TABLE_ART.w, seen.left + window.width / unit), Math.min(TABLE_ART.h, seen.top + window.height / unit)];
  const reach = SMALLEST_FIRST.filter((id) => {
    const { x, y, w, h } = CLOTH_COPIES[id];
    return kept(id) && x <= Math.max(0, seen.left) && y <= Math.max(0, seen.top) && x + w >= right && y + h >= foot;
  });
  return reach.find((id) => CLOTH_COPIES[id].px >= unit * density) ?? reach[reach.length - 1] ?? "whole";
}

/** The cloth inside its rim, in the window, with the corner of its top two. */
export function clothOf(rim: Rect): Rect & { corner: number } {
  const unit = rim.w / RIM_ART.rimW;
  const inset = RIM_ART.rim * unit;
  return { x: rim.x + inset, y: rim.y + inset, w: rim.w - 2 * inset, h: rim.h - inset, corner: (RIM_ART.corner - RIM_ART.rim) * unit };
}

/** How far past the carved suit its light runs out, in the picture's units. */
export const SUIT_GLOW = 20;
/** How many pixels of the carved suit's lights, and of the suits a royal straight presses in, lie on one unit. */
export const GROOVE_PIXELS = 4;
