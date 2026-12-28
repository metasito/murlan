import type { ComponentType } from "react";
import type { HomeMode } from "@/components/homeMenuModel";

export { GameTable } from "@/components/GameTable";

/** A game screen, once the table it draws is at hand: a phone's app holds its own. */
export const atTable = (Screen: ComponentType, _useRoom: () => HomeMode | null): ComponentType => Screen;

export const fetchTable = (): void => {};

export const onceTableIn = (open: () => void): void => open();
