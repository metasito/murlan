import React, { createContext, useContext, type ReactNode } from "react";
import type { HomeMode } from "@/components/homeMenuModel";

/** A screen that belongs to no way to play stands in online's room. */
export const NEUTRAL_ROOM: HomeMode = "online";

const RoomMode = createContext<HomeMode>(NEUTRAL_ROOM);

/** Whose room everything under this stands in: the backdrop, and the hue of every `Panel`, a dialog's included. */
export function RoomModeProvider({ mode, children }: { mode: HomeMode; children: ReactNode }) {
  return <RoomMode.Provider value={mode}>{children}</RoomMode.Provider>;
}

export const useRoomMode = (): HomeMode => useContext(RoomMode);
