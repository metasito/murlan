// The ring the lamp's legibility sampler reads round a seat, and the felt it may read, on the table
// laid out in a viewport: in that viewport's points (lib/diagnostics/lampLegibility.ts). JSX-free,
// runtime imports relative.

import type { Pixels, Ring } from "../../lib/diagnostics/lampLegibility.ts";
import { tableScale } from "../cardFaceModel.ts";
import { seatDisc } from "../seatLayout.ts";
import { designScale } from "./designScale.ts";

/** The research model's outer edge, `zoneMean(…, 17, 45)` in murlan-plans/2026-09-28-1259-lantern-review/scripts/lamp3.mjs. */
export const ANNULUS_OUTER = 45;

type Viewport = { width: number; height: number };

/** From a side seat's medal to 45 design pt of the table stretched to `viewport`. */
export function legibilityRing(viewport: Viewport): Ring {
  const { sx, sy } = designScale(viewport.width, viewport.height);
  return {
    inner: seatDisc(tableScale(viewport), "left") / 2,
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

/** What of a shot of the whole `viewport` is felt: all of it, the surface filling the window; a shot of anything else throws. */
export function feltOnly(pixels: Pixels, viewport: Viewport): Pixels {
  pixelsPerPt(pixels, viewport);
  return pixels;
}
