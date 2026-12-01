// The ring the lamp's legibility sampler reads round a seat, and the felt it may read, on the table
// laid out in a viewport: in that viewport's points (lib/diagnostics/lampLegibility.ts). JSX-free,
// runtime imports relative.

import type { Pixels, Ring } from "../../lib/diagnostics/lampLegibility.ts";
import { tableScale } from "../cardFaceModel.ts";
import { drawnDisc } from "../seatLayout.ts";
import { designScale } from "./lampRig.ts";
import { RAIL_BAND, ringRect } from "./rail.ts";

/** The research model's outer edge, `zoneMean(…, 17, 45)` in murlan-plans/2026-09-28-1259-lantern-review/scripts/lamp3.mjs. */
export const ANNULUS_OUTER = 45;

type Viewport = { width: number; height: number };

/** From the drawn disc's edge to 45 design pt of the table stretched to `viewport`. */
export function legibilityRing(viewport: Viewport): Ring {
  const { sx, sy } = designScale(viewport.width, viewport.height);
  return {
    inner: drawnDisc(tableScale(viewport)) / 2,
    outerX: ANNULUS_OUTER * sx,
    outerY: ANNULUS_OUTER * sy,
  };
}

/** A shot of the whole `viewport`'s pixels per point, the same on both axes: `annulusLuminance` reads it as one. */
export function pixelsPerPt(pixels: Pixels, viewport: Viewport): number {
  const perPt = pixels.width / viewport.width;
  if (Math.abs(pixels.height - viewport.height * perPt) > 1) {
    throw new Error(`a ${pixels.width}x${pixels.height} shot is not of a ${viewport.width}x${viewport.height} viewport`);
  }
  return perPt;
}

/**
 * A shot of the whole `viewport` with everything outside the cloth, the rail and the room, made
 * transparent: the sampler counts only felt.
 */
export function feltOnly(pixels: Pixels, viewport: Viewport): Pixels {
  const { width, height } = pixels;
  const perPt = pixelsPerPt(pixels, viewport);
  const { sx, sy } = designScale(viewport.width, viewport.height);
  const { x, y, w, h, r } = ringRect(RAIL_BAND);
  const data = Uint8ClampedArray.from(pixels.data);
  for (let j = 0; j < height; j++) {
    const py = (j + 0.5) / perPt / sy;
    const dy = Math.max(y + r - py, 0, py - (y + h - r));
    for (let i = 0; i < width; i++) {
      const px = (i + 0.5) / perPt / sx;
      const dx = Math.max(x + r - px, 0, px - (x + w - r));
      if (dx * dx + dy * dy > r * r) data[(j * width + i) * 4 + 3] = 0;
    }
  }
  return { width, height, data };
}

/** Clear air between a side seat, its disc or its name, and the rail's lit line, in points. */
export const RAIL_CLEAR = 3;

/**
 * The felt's edge on `side` over the window's rows `top` to `bottom`, at its most inboard. The felt
 * is a rounded rectangle stretched to the window, its straight sides short, so a seat beside it
 * meets the corners' curve; the shape is convex, so the most inboard is at one end of the rows.
 */
export function feltEdge(side: "left" | "right", top: number, bottom: number, viewport: Viewport): number {
  const { sx, sy } = designScale(viewport.width, viewport.height);
  const { x, y, w, h, r } = ringRect(RAIL_BAND);
  const inboard = (row: number) => {
    const off = Math.max(y + r - row / sy, 0, row / sy - (y + h - r));
    return r - Math.sqrt(Math.max(0, r * r - off * off));
  };
  const inset = Math.max(inboard(top), inboard(bottom));
  return side === "left" ? (x + inset) * sx : (x + w - inset) * sx;
}

/**
 * How far a side seat's name, over the rows `top` to `bottom`, slides inboard of its disc's outer
 * edge so the whole name stands on the felt (seatNameContrast).
 */
export function sideNameInset(side: "left" | "right", discCentreX: number, disc: number, rows: { top: number; bottom: number }, viewport: Viewport): number {
  const edge = feltEdge(side, rows.top, rows.bottom, viewport);
  return Math.max(0, side === "left" ? edge + RAIL_CLEAR - (discCentreX - disc / 2) : discCentreX + disc / 2 - (edge - RAIL_CLEAR));
}
