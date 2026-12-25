import { useEffect, useSyncExternalStore } from "react";
import { PixelRatio, Platform } from "react-native";
import { Asset } from "expo-asset";
import { useZoom } from "@/lib/device/orientation";
import type { PictureSource } from "@/lib/pictures";

/** One of the sizes a picture is kept in, and its pixels across. */
export interface Copy {
  px: number;
  picture: () => number;
}

/** The pictures a browser has decoded, held so that it keeps them. */
const held = new Map<number, HTMLImageElement>();
const coming = new Map<number, Promise<void>>();
const waiting = new Set<() => void>();
const whenOneComes = (told: () => void) => {
  waiting.add(told);
  return () => void waiting.delete(told);
};

/** The larger copy of a picture that has one, by the small one. */
const larger = new Map<PictureSource, readonly Copy[]>();

/** A picture kept `px` across and larger besides: it goes by its small copy everywhere, and what draws it finds the other here. `null` where a build goes without. */
export function inTwo(px: number, small: () => number, large: (() => number) | null): () => number {
  if (!large) return small;
  return () => {
    const picture = small();
    if (!larger.has(picture)) larger.set(picture, [{ px, picture: small }, { px: Infinity, picture: large }]);
    return picture;
  };
}

/** Fetches a picture and decodes it, so that drawing it waits for nothing. A phone's app holds its own. */
export function bring(picture: number): Promise<void> {
  if (Platform.OS !== "web" || held.has(picture)) return Promise.resolve();
  const asked = coming.get(picture);
  if (asked) return asked;
  const image = new window.Image();
  image.src = Asset.fromModule(picture).uri;
  const came = image
    .decode()
    .then(() => {
      held.set(picture, image);
      waiting.forEach((told) => told());
    })
    .finally(() => coming.delete(picture));
  coming.set(picture, came);
  return came;
}

/** The smallest copy with a pixel for each it is drawn over, or the largest. They stand smallest first. */
export const copyFor = <T extends { px: number }>(copies: readonly T[], px: number): T => copies.find((copy) => copy.px >= px) ?? copies[copies.length - 1];

/** The pixels of a file kept in the three densities. The app takes one by the screen; the web's export knows only the first. */
export const inDensities = (px: number): number => px * (Platform.OS === "web" ? 1 : Math.min(3, Math.max(1, Math.floor(PixelRatio.get()))));

/** How many of the screen's pixels one point of the page is drawn over. */
export const useDensity = (): number => useZoom() * PixelRatio.get();

/** `sharp` once it can be drawn without a wait, and `until` before. One that does not come leaves `until` standing. */
export function useBrought<T extends { picture: () => PictureSource }>(sharp: T, until: T): T {
  const picture = sharp.picture();
  const now = () => Platform.OS !== "web" || typeof picture !== "number" || sharp.picture === until.picture || held.has(picture);
  const here = useSyncExternalStore(whenOneComes, now, now);
  useEffect(() => {
    if (!here && typeof picture === "number") bring(picture).catch(() => undefined);
  }, [here, picture]);
  return here ? sharp : until;
}

/** The copy of a picture that is sharp drawn `w` points across, its smallest standing until that one has come. */
export function useSharp(copies: readonly Copy[], w: number): number {
  return useBrought(copyFor(copies, w * useDensity()), copies[0]).picture();
}

/** Any picture, or its larger copy where it is drawn `w` points across and the small one falls short. */
export function useSharpest<T extends PictureSource>(source: T, w: number): T {
  const density = useDensity();
  const copies: readonly { px: number; picture: () => PictureSource }[] = larger.get(source) ?? [{ px: 0, picture: () => source }];
  return useBrought(copyFor(copies, w * density), copies[0]).picture() as T;
}
