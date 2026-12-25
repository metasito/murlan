import { useEffect, useState } from "react";
import { PixelRatio, Platform } from "react-native";
import { Asset } from "expo-asset";
import { useZoom } from "@/lib/device/orientation";

/** One of the sizes a picture is kept in, and its pixels across. */
export interface Copy {
  px: number;
  picture: () => number;
}

/** The pictures a browser has decoded, held so that it keeps them. */
const held = new Map<number, HTMLImageElement>();
const coming = new Map<number, Promise<void>>();

/** Fetches a picture and decodes it, so that drawing it waits for nothing. A phone's app holds its own. */
export function bring(picture: number): Promise<void> {
  if (Platform.OS !== "web" || held.has(picture)) return Promise.resolve();
  const asked = coming.get(picture);
  if (asked) return asked;
  const image = new window.Image();
  image.src = Asset.fromModule(picture).uri;
  const came = image
    .decode()
    .then(() => void held.set(picture, image))
    .finally(() => coming.delete(picture));
  coming.set(picture, came);
  return came;
}

/** The smallest copy with a pixel for each it is drawn over, or the largest. They stand smallest first. */
export const copyFor = <T extends { px: number }>(copies: readonly T[], px: number): T => copies.find((copy) => copy.px >= px) ?? copies[copies.length - 1];

/** The pixels of a file kept in the three densities, which is chosen for the screen alone and not for the size it is drawn at. */
export const inDensities = (px: number): number => px * Math.min(3, Math.max(1, Math.floor(PixelRatio.get())));

/** How many of the screen's pixels one point of the page is drawn over. */
export const useDensity = (): number => useZoom() * PixelRatio.get();

/** `sharp` once it can be drawn without a wait, and `until` before. One that does not come leaves `until` standing. */
export function useBrought<T extends { picture: () => number }>(sharp: T, until: T): T {
  const [, setCame] = useState(0);
  const picture = sharp.picture();
  const here = Platform.OS !== "web" || sharp.picture === until.picture || held.has(picture);
  useEffect(() => {
    if (here) return;
    let wanted = true;
    bring(picture).then(() => wanted && setCame((n) => n + 1), () => {});
    return () => {
      wanted = false;
    };
  }, [here, picture]);
  return here ? sharp : until;
}

/** The copy of a picture that is sharp drawn `w` points across, its smallest standing until that one has come. */
export function useSharp(copies: readonly Copy[], w: number): number {
  return useBrought(copyFor(copies, w * useDensity()), copies[0]).picture();
}
