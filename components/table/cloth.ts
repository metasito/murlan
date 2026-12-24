import type { HomeMode } from "@/components/homeMenuModel";
import { useRoomMode } from "@/components/roomMode";
import { useChosenCloth, type TableFeltId } from "@/lib/cosmetics";

/** Each way to play's own cloth, in the hue of its room. */
export const CLOTH_OF_MODE: Record<HomeMode, TableFeltId> = { online: "blu", friends: "bordeaux", offline: "rosso", passAndPlay: "petrolio" };

/** The cloth on the table: the one the player chose, or else the one of the way they are playing. */
export function useCloth(): TableFeltId {
  const mode = useRoomMode();
  return useChosenCloth() ?? CLOTH_OF_MODE[mode];
}
