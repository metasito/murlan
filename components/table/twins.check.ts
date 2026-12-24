// Metro resolves a `.web.tsx` twin on web, but tsc only ever sees the native file: each twin must
// satisfy its native module's type, or a caller compiles against an export web does not have.
import type * as bakeSurface from "./bakeSurface";
import * as bakeSurfaceWeb from "./bakeSurface.web";
import type * as FoilGlint from "./FoilGlint";
import * as FoilGlintWeb from "./FoilGlint.web";
import type * as feltSkia from "./feltSkia";
import * as feltSkiaWeb from "./feltSkia.web";
import type * as particleLayer from "./particleLayer";
import * as particleLayerWeb from "./particleLayer.web";
import type * as CaptureSlot from "../CaptureSlot";
import * as CaptureSlotWeb from "../CaptureSlot.web";
import type * as ReplaySlot from "../ReplaySlot";
import * as ReplaySlotWeb from "../ReplaySlot.web";
import type * as menuSlots from "../menuSlots";
import * as menuSlotsWeb from "../menuSlots.web";
import type * as warmFelt from "./warmFelt";
import * as warmFeltWeb from "./warmFelt.web";

export const twins: [typeof bakeSurface, typeof CaptureSlot, typeof FoilGlint, typeof feltSkia, typeof menuSlots, typeof particleLayer, typeof ReplaySlot, typeof warmFelt] = [
  bakeSurfaceWeb,
  CaptureSlotWeb,
  FoilGlintWeb,
  feltSkiaWeb,
  menuSlotsWeb,
  particleLayerWeb,
  ReplaySlotWeb,
  warmFeltWeb,
];
