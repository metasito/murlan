import React from "react";
import { Room } from "@/components/parts/Room";
import { useRoomMode } from "@/components/roomMode";

/** The room a screen stands in: the stepped inside of its way to play's card. */
export function RoomBackdrop() {
  return <Room mode={useRoomMode()} />;
}
