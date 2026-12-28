import { Asset } from "expo-asset";
import { useEffect, useState } from "react";
import { Image, Platform } from "react-native";

/** Fetches pictures before what they draw is on screen. Only the web has any to fetch: a phone's app holds its own. */
export function fetchPictures(pictures: readonly number[]): void {
  if (Platform.OS !== "web") return;
  for (const picture of pictures) Image.prefetch(Asset.fromModule(picture).uri).catch(() => {});
}

/** The same in groups, each once the one before it has come or failed: on a slow line what is needed first is there first. No further group is begun once nothing is `wanted`. */
export async function fetchInTurn(groups: readonly (readonly number[])[], wanted: () => boolean, came?: (picture: number) => void): Promise<void> {
  if (Platform.OS !== "web") return;
  for (const group of groups) {
    if (!wanted()) return;
    await Promise.allSettled(group.map((picture) => Image.prefetch(Asset.fromModule(picture).uri).then(() => came?.(picture))));
  }
}

/** The same object each time it is drawn: another one is another picture. */
export type PictureSource = number | { uri: string };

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
