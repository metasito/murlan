// Metro resolves a `.web.tsx` twin on web, but tsc only ever sees the native file: each twin must
// satisfy its native module's type, or a caller compiles against an export web does not have.
import type * as particleLayer from "./particleLayer";
import * as particleLayerWeb from "./particleLayer.web";
import type * as CaptureSlot from "../CaptureSlot";
import * as CaptureSlotWeb from "../CaptureSlot.web";
import type * as ReplaySlot from "../ReplaySlot";
import * as ReplaySlotWeb from "../ReplaySlot.web";
import type * as menuSlots from "../menuSlots";
import * as menuSlotsWeb from "../menuSlots.web";

export const twins: [typeof CaptureSlot, typeof menuSlots, typeof particleLayer, typeof ReplaySlot] = [CaptureSlotWeb, menuSlotsWeb, particleLayerWeb, ReplaySlotWeb];
