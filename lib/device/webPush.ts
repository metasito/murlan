// What the Friends screen offers about notifications on a phone's own build. A browser's is
// webPush.web.ts.
import { Platform } from "react-native";
import { registerForPush } from "./pushRegistration";

/** "ask": a tap may ask for permission. "install": this iPhone or iPad gets pushes only as a Home Screen app. */
export type PushOffer = "ask" | "install" | null;

export async function pushOffer(): Promise<PushOffer> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return null;
  try {
    const { granted, canAskAgain } = await (await import("expo-notifications")).getPermissionsAsync();
    return !granted && canAskAgain ? "ask" : null;
  } catch {
    return null;
  }
}

/** From a tap only: the system asks once. */
export async function askForPush(): Promise<void> {
  await registerForPush({ ask: true });
}
