/** What home needs to fly into a room. On web it comes with the inner screens, after the first load: until then a room simply opens. */
import type { HomeMode } from "@/components/homeMenuModel";
import { framePictures } from "@/components/parts/Frame";
import { portraitPictures } from "@/components/parts/Portrait";
import { CLOTH_OF_MODE } from "@/components/table/cloth";
import { tablePictures } from "@/components/table/tableArt";
import type { TableFeltId } from "@/lib/cosmetics";
import type { Locale, TFn } from "@/lib/i18n";
import { linkPictures } from "./CodeTiles";
import type { RoomDraft } from "./flightPlan";
import { hasJester } from "./Seats";
import { suitPictures } from "./suits";
import { firstTable } from "./useTableSetup";

export { insidePicture } from "@/components/parts/Room";
export { HandOffCard } from "./HandOffCard";
export { FlyingRoom } from "./FlyingRoom";

/** Whether the thing on home's front card is among what the camera takes in and brings back: bots without the jester leave home's own where it is. With no `draft` the room opens on its first table, `me` at it. */
export const bringsObject = (mode: HomeMode, draft: RoomDraft | undefined, me: string, t: TFn): boolean =>
  mode === "online" || mode === "friends" || (mode === "offline" && hasJester(draft && "table" in draft ? draft.table : firstTable(mode, me, t)));

/** Every picture a room's things are drawn from. */
export const roomPictures = (): number[] => [...framePictures(), ...portraitPictures(), ...suitPictures(), ...linkPictures()];

/** Every picture a table out of any of the rooms opens with. */
export const tableOfRooms = (chosen: TableFeltId | null, locale: Locale): number[] => tablePictures(chosen ? [chosen] : Object.values(CLOTH_OF_MODE), locale);
