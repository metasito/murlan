/** What home needs to fly into a room. On web it comes with the inner screens, after the first load: until then a room simply opens. */
import { framePictures } from "@/components/parts/Frame";
import { portraitPictures } from "@/components/parts/Portrait";
import { linkPictures } from "./CodeTiles";
import type { RoomDraft } from "./flightPlan";
import { hasJester } from "./Seats";
import { suitPictures } from "./suits";

export { warmInsides } from "@/components/parts/Room";
export { HandOffCard } from "./HandOffCard";
export { FlyingRoom } from "./FlyingRoom";

/** Whether the thing on home's front card is among what the camera brings back: bots without the jester leave home's own where it is. */
export const bringsObject = (draft: RoomDraft): boolean => !("table" in draft) || (draft.mode === "offline" && hasJester(draft.table));

/** Every picture a room's things are drawn from. */
export const roomPictures = (): number[] => [...framePictures(), ...portraitPictures(), ...suitPictures(), ...linkPictures()];
