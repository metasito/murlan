import { Linking, Platform } from "react-native";
import Constants from "expo-constants";

export type UpdateAction = "store" | "reload" | "none";

const androidPackage = () => (Platform.OS === "android" ? Constants.expoConfig?.android?.package : undefined);

/**
 * What updating means here. Web reloads the bundle the server serves; a native build is only
 * updated through its store. Android is derived from the package in app.json; iOS has none until
 * `ascAppId` in eas.json is a real App Store Connect id, so iOS native offers no button rather
 * than a reload that loads the same bundle.
 */
export function updateAction(): UpdateAction {
  if (Platform.OS === "web") return "reload";
  return androidPackage() ? "store" : "none";
}

/** The Play Store app first, its web page when no handler takes `market://`. */
export async function openStore(): Promise<boolean> {
  const id = androidPackage();
  if (!id) return false;
  try {
    await Linking.openURL(`market://details?id=${id}`);
  } catch {
    await Linking.openURL(`https://play.google.com/store/apps/details?id=${id}`);
  }
  return true;
}
