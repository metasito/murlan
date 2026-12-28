/** What home needs to fly into a room. On web it comes with the inner screens, after the first load: until then a room simply opens. */
import { PixelRatio } from "react-native";
import type { HomeMode } from "@/components/homeMenuModel";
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
export const bringsObject = (mode: HomeMode, draft: RoomDraft | undefined, me: string, t: TFn): boolean =>
  mode === "online" || mode === "friends" || (mode === "offline" && hasJester(draft && "table" in draft ? draft.table : firstTable(mode, me, t)));

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

/** Every picture a room's things are drawn from in this window, a browser's. */
export const roomPictures = (window: { width: number; height: number }, density: number): number[] => [...portraitPictures(placesLayout(window, NO_INSETS).places.w, density), ...suitPictures(), ...linkPictures()];

/** Every picture a table out of any of the rooms opens with in this window, a browser's and the whole of it (`useWholeWindow`), between its `insets`: its cloth sharp last. */
export function tableOfRooms(chosen: TableFeltId | null, locale: Locale, window: { width: number; height: number }, insets: EdgeInsets): number[] {
  const cloths = chosen ? [chosen] : Object.values(CLOTH_OF_MODE);
  const { rim } = tableLayout({ ...window, insets });
  const copy = clothCopyFor(rim, window, PixelRatio.get());
  return [...tablePictures(cloths, locale), ...cloths.map((id) => TABLE_COPIES[id][copy]())];
}
