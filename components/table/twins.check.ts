// Metro resolves a `.web.tsx` twin on web, but tsc only ever sees the native file: each twin must
// satisfy its native module's type, or a caller compiles against an export web does not have.
import type * as bakeSurface from "./bakeSurface";
import * as bakeSurfaceWeb from "./bakeSurface.web";
import type * as FoilMask from "./FoilMask";
import * as FoilMaskWeb from "./FoilMask.web";
import type * as FanGlossSlot from "./FanGlossSlot";
import * as FanGlossSlotWeb from "./FanGlossSlot.web";
import type * as feltSkia from "./feltSkia";
import * as feltSkiaWeb from "./feltSkia.web";
import type * as particleLayer from "./particleLayer";
import * as particleLayerWeb from "./particleLayer.web";
import type * as warmFelt from "./warmFelt";
import * as warmFeltWeb from "./warmFelt.web";

export const twins: [typeof bakeSurface, typeof FanGlossSlot, typeof FoilMask, typeof feltSkia, typeof particleLayer, typeof warmFelt] = [
  bakeSurfaceWeb,
  FanGlossSlotWeb,
  FoilMaskWeb,
  feltSkiaWeb,
  particleLayerWeb,
  warmFeltWeb,
];
