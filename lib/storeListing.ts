import { Linking, Platform } from "react-native";
import Constants from "expo-constants";

/** `ascAppId` in eas.json, which `tests/native/terminalNotice.test.tsx` holds it to. */
const APP_STORE_ID = "6853677211";

/** The store's app first, its web page when no handler takes `market://`. */
export async function openStore(): Promise<void> {
  if (Platform.OS === "ios") return void (await Linking.openURL(`https://apps.apple.com/app/id${APP_STORE_ID}`));
  const id = Constants.expoConfig?.android?.package;
  if (!id) return;
  try {
    await Linking.openURL(`market://details?id=${id}`);
  } catch {
    await Linking.openURL(`https://play.google.com/store/apps/details?id=${id}`);
  }
}
