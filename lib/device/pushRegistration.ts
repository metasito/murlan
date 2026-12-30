// Registering this device for notifications, and forgetting it again.
//
// The only notification the app sends is a friend's game invite that arrived
// while the player was not looking (server/socket/friendships.ts). Permission is therefore
// asked from a tap on the Friends screen (webPush.ts) rather than at launch: iOS asks once and
// remembers the answer forever, and a launch-time prompt for a game the player
// has not yet decided to play with anyone is the one most reliably denied.
import { Platform } from "react-native";
import Constants from "expo-constants";
import { api } from "../query-client";
import { getLocale } from "../i18n";

/** The device's Expo push token, once registered for the signed-in account. */
let currentToken: string | null = null;
/** What the server was last told this device reads, so a language change re-registers. */
let registeredLocale: string | null = null;

/** A browser subscribes in pushRegistration.web.ts; this file is the phone apps'. */
const supported = () => Platform.OS === "ios" || Platform.OS === "android";

/**
 * Loaded on demand, and only on a platform that can use it.
 *
 * expo-notifications registers a push-token listener as it initialises and
 * warns that the listener does nothing on web. Importing it at module scope
 * put that warning in every web session — the platform the game is actually
 * played on today — for a module web never calls.
 */
async function notifications() {
  return import("expo-notifications");
}

/**
 * The EAS project this build belongs to. `getExpoPushTokenAsync` needs it, and
 * a build linked to no EAS project has no such id — in which case there is no token to get
 * and nothing to register.
 */
function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/**
 * Registers this device's token with the server, where permission is already given or, with `ask`,
 * is given now. `ask` is a tap's alone.
 *
 * Returns quietly on every path that cannot produce a token — web, a build
 * with no EAS project, a denied prompt — because none of them is an error the
 * player should be told about. Safe to call on every visit to the screen:
 * re-registering an unchanged token is one idempotent upsert.
 */
export async function registerForPush({ ask = false }: { ask?: boolean } = {}): Promise<void> {
  if (!supported()) return;

  const id = projectId();
  if (!id) return;

  try {
    const Notifications = await notifications();
    const existing = await Notifications.getPermissionsAsync();
    let granted = existing.granted;

    // canAskAgain is false once the player has said no. Asking anyway is a
    // no-op on iOS and a second dialog nobody wants on Android.
    if (ask && !granted && existing.canAskAgain) {
      // Android 13 shows no prompt until the app has a notification channel.
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync("default", { name: "Murlan Royale", importance: Notifications.AndroidImportance.HIGH });
      }
      granted = (await Notifications.requestPermissionsAsync()).granted;
    }
    if (!granted) return;

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    const locale = getLocale();
    if (!token || (token === currentToken && locale === registeredLocale)) return;

    await api("POST push/token", {
      body: { token, platform: Platform.OS === "ios" ? "ios" : "android", locale },
    });
    currentToken = token;
    registeredLocale = locale;
  } catch {
    // A device that cannot register simply does not get notifications.
  }
}

/**
 * After logout. The server withdraws the device with the session; this only
 * stops the next account's registration being skipped as already sent.
 */
export function forgetPushRegistration(): void {
  currentToken = null;
  registeredLocale = null;
}
