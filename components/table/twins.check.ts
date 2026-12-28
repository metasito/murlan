// Metro resolves a `.web.tsx` twin on web, but tsc only ever sees the native file: each twin must
// satisfy its native module's type, or a caller compiles against an export web does not have.
import type * as medalsSlot from "./medalsSlot";
import * as medalsSlotWeb from "./medalsSlot.web";
import type * as particleLayer from "./particleLayer";
import * as particleLayerWeb from "./particleLayer.web";
import type * as settingsSheetSlot from "./settingsSheetSlot";
import * as settingsSheetSlotWeb from "./settingsSheetSlot.web";
import type * as CaptureSlot from "../CaptureSlot";
import * as CaptureSlotWeb from "../CaptureSlot.web";
import type * as ReplaySlot from "../ReplaySlot";
import * as ReplaySlotWeb from "../ReplaySlot.web";
import type * as menuSlots from "../menuSlots";
import * as menuSlotsWeb from "../menuSlots.web";
import type * as gameTableSlot from "../gameTableSlot";
import * as gameTableSlotWeb from "../gameTableSlot.web";
import type * as roomsSlot from "../rooms/roomsSlot";
import * as roomsSlotWeb from "../rooms/roomsSlot.web";
import type * as Pressable from "../parts/Pressable";
import * as PressableWeb from "../parts/Pressable.web";

export const twins: [typeof CaptureSlot, typeof gameTableSlot, typeof medalsSlot, typeof menuSlots, typeof particleLayer, typeof Pressable, typeof ReplaySlot, typeof roomsSlot, typeof settingsSheetSlot] = [CaptureSlotWeb, gameTableSlotWeb, medalsSlotWeb, menuSlotsWeb, particleLayerWeb, PressableWeb, ReplaySlotWeb, roomsSlotWeb, settingsSheetSlotWeb];
