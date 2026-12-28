import type { HomeMode } from "@/components/homeMenuModel";

let way: HomeMode | null = null;

/** The way to play last gone into: home opens on it again for as long as the app stands. */
export const keepWay = (mode: HomeMode): void => void (way = mode);
export const lastWay = (): HomeMode | null => way;
/** Whoever plays now has not gone anywhere yet. */
export const forgetWay = (): void => void (way = null);
