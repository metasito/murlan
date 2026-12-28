import { useEffect, useState } from "react";
import { PixelRatio, Platform } from "react-native";
import { useZoom } from "@/lib/device/orientation";
import { AGAIN_AFTER_MS, fetchPicture, isFetched, uriOf, type PictureSource } from "@/lib/pictures";
import { HeldPictures } from "@/lib/sharpHeld";

/** One of the sizes a picture is kept in, and its pixels across. */
export interface Copy {
  px: number;
  picture: () => number;
}

/** One screen of decoded pixels and the table over it: what a browser is asked to keep, and no more. */
const heldCapBytes = (): number => 2 * window.innerWidth * window.innerHeight * (window.devicePixelRatio || 1) ** 2 * 4;

/** The pictures a browser has decoded, held so that it keeps them, under that cap. */
const held = new HeldPictures<PictureSource, HTMLImageElement>(heldCapBytes);
const coming = new Map<PictureSource, Promise<void>>();

/** The larger copy of a picture that has one, by the small one. */
const larger = new Map<PictureSource, readonly Copy[]>();

/** A picture kept `px` across and larger besides, where this device has any use for that: it goes by its small copy everywhere, and what draws it finds the other here. */
export function inTwo(px: number, small: () => number, large: (() => number) | null): () => number {
  return () => {
    const picture = small();
    if (large && !larger.has(picture)) larger.set(picture, [{ px, picture: small }, { px: Infinity, picture: large }]);
    return picture;
  };
}

/** How long the sharp copies wait for the small ones, so that one which hangs holds none of them back for good. */
const SMALL_FIRST_MS = 3000;
const standing = new Set<Promise<void>>();

/** Once this small copy is in, and every other one drawn with it: on a slow line a larger one beside them holds them all back. */
export function smallOnesIn(small: PictureSource): Promise<void> {
  const came = Promise.race([fetchPicture(small), new Promise<void>((late) => setTimeout(late, SMALL_FIRST_MS))]);
  standing.add(came);
  void came.then(() => standing.delete(came));
  return smallPicturesIn();
}

/** Once every small picture asked for is in, those asked for meanwhile too. */
export async function smallPicturesIn(): Promise<void> {
  // A turn later, when all that mounts in this pass has asked.
  await Promise.resolve();
  while (standing.size > 0) await Promise.all(standing);
}

/** Fetches a picture and decodes it, so that drawing it waits for nothing. A phone's app holds its own. */
export function bring(picture: PictureSource): Promise<void> {
  if (Platform.OS !== "web") return Promise.resolve();
  if (held.has(picture)) {
    held.touch(picture);
    return Promise.resolve();
  }
  const asked = coming.get(picture);
  if (asked) return asked;
  const image = new window.Image();
  const uri = uriOf(picture);
  image.src = uri;
  // The prefetch keeps the file at hand once `held` lets the decoded pixels go.
  const came = Promise.all([image.decode(), fetchPicture(picture)])
    .then(() => held.hold(picture, image, (image.naturalWidth || image.width) * (image.naturalHeight || image.height) * 4))
    .finally(() => coming.delete(picture));
  coming.set(picture, came);
  return came;
}

/** Has a picture decoded that stands unseen, so that the frame it first shows in waits for nothing. Outside `held`, whose room the cards' faces need: the page holds this one by drawing it. */
export function useDecoded(picture: PictureSource): void {
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const image = new window.Image();
    image.src = uriOf(picture);
    image.decode().catch(() => undefined);
  }, [picture]);
}

/** The smallest copy with a pixel for each it is drawn over, or the largest. They stand smallest first. */
export const copyFor = <T extends { px: number }>(copies: readonly T[], px: number): T => copies.find((copy) => copy.px >= px) ?? copies[copies.length - 1];

/** The pixels of a file kept in the three densities. The app takes one by the screen; the web's export knows only the first. */
export const inDensities = (px: number): number => px * (Platform.OS === "web" ? 1 : Math.min(3, Math.max(1, Math.floor(PixelRatio.get()))));

/** How many of the screen's pixels one point of the page is drawn over. */
export const useDensity = (): number => useZoom() * PixelRatio.get();

/** `sharp` once it can be drawn without a wait, and `until` before. One that does not come is asked for again as any picture is (`usePicture`), and leaves `until` standing. */
export function useBrought<T extends { picture: () => PictureSource }>(sharp: T, until: T): T {
  const [came, setCame] = useState<PictureSource | null>(null);
  const picture = sharp.picture();
  const small = until.picture();
  // The compiler keeps what `held` answered for a picture until something this reads changes: the state has to say which came.
  const here = Platform.OS !== "web" || sharp.picture === until.picture || came === picture || held.has(picture);
  useEffect(() => {
    if (Platform.OS === "web" && picture === small && !isFetched(small)) void smallOnesIn(small);
    if (here) return;
    let wanted = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const ask = (failures: number) => {
      bring(picture).then(
        () => wanted && setCame(picture),
        () => {
          if (wanted && failures < AGAIN_AFTER_MS.length) again = setTimeout(() => ask(failures + 1), AGAIN_AFTER_MS[failures]);
        }
      );
    };
    if (isFetched(picture)) ask(0);
    else void smallOnesIn(small).then(() => wanted && ask(0));
    return () => {
      wanted = false;
      clearTimeout(again);
    };
  }, [here, picture, small]);
  const drawn = here ? sharp : until;
  const drawnPicture = drawn.picture();
  // What is drawn is never evicted from under the table, and the copy that
  // stood until the sharp one came is let go once it stands in its place.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const undraw = held.draw(drawnPicture);
    if (here && small !== picture) held.release(small);
    return undraw;
  }, [drawnPicture, here, picture, small]);
  return drawn;
}

/** The copy of a picture that is sharp drawn `w` points across, its smallest standing until that one has come. */
export function useSharp(copies: readonly Copy[], w: number): number {
  return useBrought(copyFor(copies, w * useDensity()), copies[0]).picture();
}

const copiesOf = <T extends PictureSource>(source: T): readonly { px: number; picture: () => PictureSource }[] => larger.get(source) ?? [{ px: 0, picture: () => source }];

/** What drawing a picture `w` points across asks for (`useSharpest`), to fetch before it is drawn: its small copy stands until the larger has come. */
export function drawnFrom(source: number, w: number, density: number): number[] {
  const { picture } = copyFor(copiesOf(source), w * density);
  return picture() === source ? [source] : [source, picture() as number];
}

/** Any picture, or its larger copy where it is drawn `w` points across and the small one falls short. */
export function useSharpest<T extends PictureSource>(source: T, w: number): T {
  const density = useDensity();
  const copies = copiesOf(source);
  return useBrought(copyFor(copies, w * density), copies[0]).picture() as T;
}
