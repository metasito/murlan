// The table's settings come with the screens behind home, which every way to a table passes (docs/engineering/BUNDLE.md).
import { createElement, Fragment, useEffect, type ComponentProps } from "react";
import { innerChunk } from "@/components/menuChunks";
import { chunk, useChunk } from "@/lib/chunk";
import type * as Sheet from "./settingsSheet";

const sheet = chunk(async () => (await innerChunk()).tableSettings);

export function GameSettingsSheet(props: ComponentProps<typeof Sheet.GameSettingsSheet>) {
  const { loaded, failed } = useChunk(sheet);
  const { onClose } = props;
  // The table stands inert behind an open sheet: without one to show it is given back, and the next press asks again.
  useEffect(() => {
    if (failed) onClose();
  }, [failed, onClose]);
  return loaded ? createElement(loaded.GameSettingsSheet, props) : createElement(Fragment);
}

export function SheetSwitch(props: ComponentProps<typeof Sheet.SheetSwitch>) {
  const { loaded } = useChunk(sheet);
  return loaded ? createElement(loaded.SheetSwitch, props) : createElement(Fragment);
}

export function PlayerSheet(props: ComponentProps<typeof Sheet.PlayerSheet>) {
  const { loaded } = useChunk(sheet);
  return loaded ? createElement(loaded.PlayerSheet, props) : createElement(Fragment);
}
