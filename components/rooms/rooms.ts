/** What home needs to fly into a room. On web it comes with the inner screens, after the first load: until then a room simply opens. */
import { Dimensions, PixelRatio } from "react-native";
import type { HomeMode } from "@/components/homeMenuModel";
import { framePictures } from "@/components/parts/Frame";
import { portraitPictures } from "@/components/parts/Portrait";
import { CLOTH_OF_MODE } from "@/components/table/cloth";
import { TABLE_COPIES, tablePictures } from "@/components/table/tableArt";
import { clothCopyFor } from "@/components/table/clothRect";
import { tableLayout } from "@/components/tableLayout";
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

/** Every picture a table out of any of the rooms opens with in a browser: its cloth sharp last. By the window itself: a table is not drawn larger with it, as home is (lib/device/orientation.tsx). */
export function tableOfRooms(chosen: TableFeltId | null, locale: Locale): number[] {
  const { width, height } = Dimensions.get("window");
  const window = { width, height };
  const cloths = chosen ? [chosen] : Object.values(CLOTH_OF_MODE);
  const { rim } = tableLayout({ ...window, insets: { top: 0, right: 0, bottom: 0, left: 0 } });
  const copy = clothCopyFor(rim, window, PixelRatio.get());
  return [...tablePictures(cloths, locale), ...cloths.map((id) => TABLE_COPIES[id][copy]())];
}
