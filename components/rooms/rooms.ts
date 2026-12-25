/** What home needs to fly into a room. On web it comes with the inner screens, after the first load: until then a room simply opens. */
import { framePictures } from "@/components/parts/Frame";
import { portraitPictures } from "@/components/parts/Portrait";
import { CLOTH_OF_MODE } from "@/components/table/cloth";
import { tablePictures } from "@/components/table/tableArt";
import type { TableFeltId } from "@/lib/cosmetics";
import type { Locale } from "@/lib/i18n";
import { linkPictures } from "./CodeTiles";
import type { RoomDraft } from "./flightPlan";
import { hasJester } from "./Seats";
import { suitPictures } from "./suits";

export { insidePicture } from "@/components/parts/Room";
export { HandOffCard } from "./HandOffCard";
export { FlyingRoom } from "./FlyingRoom";

/** Whether the thing on home's front card is among what the camera brings back: bots without the jester leave home's own where it is. */
export const bringsObject = (draft: RoomDraft): boolean => !("table" in draft) || (draft.mode === "offline" && hasJester(draft.table));

/** Every picture a room's things are drawn from. */
export const roomPictures = (): number[] => [...framePictures(), ...portraitPictures(), ...suitPictures(), ...linkPictures()];

/** Every picture a table out of any of the rooms opens with. */
export const tableOfRooms = (chosen: TableFeltId | null, locale: Locale): number[] => tablePictures(chosen ? [chosen] : Object.values(CLOTH_OF_MODE), locale);
