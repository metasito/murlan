import { Asset } from "expo-asset";
import { Image, Platform } from "react-native";

/** Fetches pictures before what they draw is on screen. Only the web has any to fetch: a phone's app holds its own. */
export function fetchPictures(pictures: readonly number[]): void {
  if (Platform.OS !== "web") return;
  for (const picture of pictures) Image.prefetch(Asset.fromModule(picture).uri).catch(() => {});
}
