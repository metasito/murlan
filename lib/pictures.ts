import { Asset } from "expo-asset";
import { useEffect, useState } from "react";
import { Image, Platform } from "react-native";

/** The same object each time it is drawn: another one is another picture. */
export type PictureSource = number | { uri: string };

// Metro's web export makes of a picture the object `{ uri, width, height }`, never the number its types say.
export const uriOf = (picture: PictureSource): string => (typeof picture === "number" ? Asset.fromModule(picture).uri : picture.uri);

/** The files a browser has fetched, and those on their way, by address. */
const fetched = new Set<string>();
const fetching = new Map<string, Promise<void>>();
export const isFetched = (picture: PictureSource): boolean => fetched.has(uriOf(picture));

/** Settles once the picture's file has come or failed, and asks once however many draw it. */
export function fetchPicture(picture: PictureSource): Promise<void> {
  const uri = uriOf(picture);
  const asked = fetched.has(uri) ? Promise.resolve() : fetching.get(uri);
  if (asked) return asked;
  const came = Promise.allSettled([Image.prefetch(uri)]).then(([{ status }]) => {
    fetching.delete(uri);
    if (status === "fulfilled") fetched.add(uri);
  });
  fetching.set(uri, came);
  return came;
}

/** Fetches pictures before what they draw is on screen. Only the web has any to fetch: a phone's app holds its own. */
export function fetchPictures(pictures: readonly number[]): void {
  if (Platform.OS !== "web") return;
  for (const picture of pictures) void fetchPicture(picture);
}

/** The same in groups, each once the one before it has come or failed: on a slow line what is needed first is there first. No further group is begun once nothing is `wanted`. */
export async function fetchInTurn(groups: readonly (readonly number[])[], wanted: () => boolean, came?: (picture: number) => void): Promise<void> {
  if (Platform.OS !== "web") return;
  for (const group of groups) {
    if (!wanted()) return;
    await Promise.all(group.map((picture) => fetchPicture(picture).then(() => isFetched(picture) && came?.(picture))));
  }
}

/** How long after each failure a picture is asked for again; past the last one it stays away. */
export const AGAIN_AFTER_MS = [1500, 6000];

/**
 * Asks again for a picture that failed to come. `missing` says when to draw something in its place: from its first
 * failure until it is there. `asked` is the image's key, since only a new image asks again.
 */
export function usePicture(source: PictureSource) {
  const [last, setLast] = useState<{ source: PictureSource; failures: number; asked: number; came: boolean }>({ source, failures: 0, asked: 0, came: false });
  const now = last.source === source ? last : { source, failures: 0, asked: 0, came: false };
  const { failures, asked, came } = now;
  useEffect(() => {
    if (failures === asked || failures > AGAIN_AFTER_MS.length) return;
    const again = setTimeout(() => setLast({ source, failures, asked: failures, came: false }), AGAIN_AFTER_MS[failures - 1]);
    return () => clearTimeout(again);
  }, [source, failures, asked]);
  return {
    asked,
    missing: failures > 0 && !came,
    onError: () => setLast({ ...now, failures: asked + 1 }),
    onLoad: asked > 0 ? () => setLast({ ...now, came: true }) : undefined,
  };
}
