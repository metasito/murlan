/** What home needs to fly into a room. On web it comes with the inner screens, after the first load: until then a room simply opens. */
import { PixelRatio } from "react-native";
import type { HomeMode } from "@/components/homeMenuModel";
import type { Chosen } from "@/components/parts/figureModel";
import { portraitPictures } from "@/components/parts/Portrait";
import { CLOTH_OF_MODE } from "@/components/table/cloth";
import { TABLE_COPIES, tablePictures } from "@/components/table/tableArt";
import { clothCopyFor } from "@/components/table/clothRect";
import type { EdgeInsets } from "@/components/tableFrame";
import { tableLayout } from "@/components/tableLayout";
import type { TableFeltId } from "@/lib/cosmetics";
import type { Locale, TFn } from "@/lib/i18n";
import { linkPictures } from "./CodeTiles";
import type { RoomDraft } from "./flightPlan";
import { hasJester } from "./Seats";
import { placesLayout } from "./placesLayout";
import { suitPictures } from "./suits";
import { firstTable } from "./useTableSetup";

export { insidePictures } from "@/components/parts/Room";
export { HandOffCard } from "./HandOffCard";
export { FlyingRoom } from "./FlyingRoom";

/** Whether the thing on home's front card is among what the camera takes in and brings back: bots without the jester leave home's own where it is. With no `draft` the room opens on its first table, `me` at it. */
export const bringsObject = (mode: HomeMode, draft: RoomDraft | undefined, me: string, t: TFn, chosen: Chosen): boolean =>
  mode === "online" || mode === "friends" || (mode === "offline" && hasJester(draft && "table" in draft ? draft.table : firstTable(mode, me, t), chosen));

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

/** Every picture a room's things are drawn from in this window, a browser's. */
export const roomPictures = (window: { width: number; height: number }, density: number): number[] => [...portraitPictures(placesLayout(window, NO_INSETS).places.w, density), ...suitPictures(), ...linkPictures()];

/** Every picture a table out of any of the rooms opens with: its cloth's small copy, which stands until the sharp one has come. */
export const tableOfRooms = (chosen: TableFeltId | null, locale: Locale): number[] => tablePictures(chosen ? [chosen] : Object.values(CLOTH_OF_MODE), locale);

/** The sharp cloth of the table out of this room, in a browser's window and the whole of it (`useWholeWindow`), between its `insets`. */
export function sharpTableOf(mode: HomeMode, chosen: TableFeltId | null, window: { width: number; height: number }, insets: EdgeInsets): number {
  const { rim } = tableLayout({ ...window, insets });
  return TABLE_COPIES[chosen ?? CLOTH_OF_MODE[mode]][clothCopyFor(rim, window, PixelRatio.get())]();
}
