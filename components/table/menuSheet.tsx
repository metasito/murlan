import type { ComponentProps } from "react";
import { useLeaving } from "@/components/sheetMotion";
import { GameSettingsSheet } from "./settingsSheetSlot";

/** The table's menu while it is open, and for as long as it takes to go. */
export function MenuSheet({ open, ...sheet }: Omit<ComponentProps<typeof GameSettingsSheet>, "open" | "light"> & { open: boolean }) {
  const { there, style } = useLeaving(open);
  return there ? <GameSettingsSheet {...sheet} open={open} light={style} /> : null;
}
