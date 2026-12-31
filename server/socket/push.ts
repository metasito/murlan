// Push notifications: the stores of native tokens and browser subscriptions, and what delivers to each.
//
// Wired to friend invites, deliberately, and not to turns — the reasoning
// comes down to the two clocks in server/socket/socket.ts: a player is
// auto-passed after 30s and loses the seat to a bot after 60s, which no
// notification can beat.
import { now } from "../http/clock.ts";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, transaction } from "../store/db.ts";
import { lockUsers } from "../store/userLock.ts";
import { pushTokens, webPushSubscriptions } from "../../shared/schema.ts";
import { sendWebPushes, vapidKeys, type WebPushTarget } from "./webPush.ts";
import type { Locale } from "../../shared/i18n.ts";
import { logger } from "../shared/logger.ts";
import { buildPushRequest, deadTokens, type ExpoTicket, type PushDevice, type PushMessage } from "./pushShape.ts";
import { testOnlyEnv } from "../http/testOnlyEnv.ts";
import { OUTBOUND_TIMEOUT_MS } from "../http/outbound.ts";

export type { PushMessage };

/**
 * Expo's push service. One POST, one JSON response, no SDK.
 *
 * Overridable so a test can point it at a local stub. Without that, testing
 * that an invite actually reaches this code would mean sending invented
 * tokens to Expo's production service on every run. The default is the real
 * endpoint, so an unset variable is the shipping behaviour.
 */
const expoPushUrl = () =>
  testOnlyEnv("MURLAN_EXPO_PUSH_URL") ?? "https://exp.host/--/api/v2/push/send";

/**
 * How many devices one account may be reachable on.
 *
 * A person has a handful. The cap is not about them: a token is accepted on an
 * authenticated request and keyed on itself, so without a bound an account
 * could register unlimited distinct well-formed tokens — rows that never
 * expire, and that every later invite would fan out to in a single request to
 * Expo. Five is generous for real use and bounds both.
 */
export const MAX_DEVICES_PER_USER = 5;

/**
 * Registers, or re-registers, one device, and forgets the account's oldest.
 * Under the user's row lock: two devices registering at once would otherwise
 * each prune with a keep-list that has not seen the other.
 */
export async function savePushToken(
  userId: string,
  token: string,
  platform: string,
  locale: Locale
): Promise<void> {
  await transaction(async (tx) => {
    await lockUsers(tx, [userId]);
    await tx
      .insert(pushTokens)
      .values({ token, userId, platform, locale, updatedAt: new Date(now()) })
      .onConflictDoUpdate({
        target: pushTokens.token,
        set: { userId, platform, locale, updatedAt: new Date(now()) },
      });
    await tx.delete(pushTokens).where(
      and(
        eq(pushTokens.userId, userId),
        sql`${pushTokens.token} NOT IN (
          SELECT ${pushTokens.token} FROM ${pushTokens}
          WHERE ${pushTokens.userId} = ${userId}
          ORDER BY ${pushTokens.updatedAt} DESC, ${pushTokens.token} DESC
          LIMIT ${MAX_DEVICES_PER_USER}
        )`
      )
    );
  });
}

/**
 * Forgets one device. Called on logout: the next person to hold this phone
 * must not receive the last one's invites.
 *
 * Scoped to the caller's own row: knowing a token is not authority over the
 * phone it points at.
 */
export async function deletePushToken(userId: string, token: string): Promise<void> {
  await db()
    .delete(pushTokens)
    .where(and(eq(pushTokens.userId, userId), eq(pushTokens.token, token)));
}

/** `savePushToken` for a browser, under the same lock and the same cap. */
export async function saveWebPushSubscription(userId: string, { endpoint, p256dh, auth, locale }: WebPushTarget): Promise<void> {
  await transaction(async (tx) => {
    await lockUsers(tx, [userId]);
    const row = { userId, p256dh, auth, locale, updatedAt: new Date(now()) };
    await tx
      .insert(webPushSubscriptions)
      .values({ endpoint, ...row })
      .onConflictDoUpdate({ target: webPushSubscriptions.endpoint, set: row });
    await tx.delete(webPushSubscriptions).where(
      and(
        eq(webPushSubscriptions.userId, userId),
        sql`${webPushSubscriptions.endpoint} NOT IN (
          SELECT ${webPushSubscriptions.endpoint} FROM ${webPushSubscriptions}
          WHERE ${webPushSubscriptions.userId} = ${userId}
          ORDER BY ${webPushSubscriptions.updatedAt} DESC, ${webPushSubscriptions.endpoint} DESC
          LIMIT ${MAX_DEVICES_PER_USER}
        )`
      )
    );
  });
}

/** `deletePushToken` for a browser. */
export async function deleteWebPushSubscription(userId: string, endpoint: string): Promise<void> {
  await db()
    .delete(webPushSubscriptions)
    .where(and(eq(webPushSubscriptions.userId, userId), eq(webPushSubscriptions.endpoint, endpoint)));
}

async function tokensFor(userId: string): Promise<PushDevice[]> {
  return db()
    .select({ token: pushTokens.token, locale: pushTokens.locale })
    .from(pushTokens)
    .where(eq(pushTokens.userId, userId));
}

/** Of `userIds`, those `notifyUser` has somewhere to send to. */
export async function notifiableAmong(userIds: readonly string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const ids = [...userIds];
  const [devices, browsers] = await Promise.all([
    db().selectDistinct({ userId: pushTokens.userId }).from(pushTokens).where(inArray(pushTokens.userId, ids)),
    vapidKeys()
      ? db().selectDistinct({ userId: webPushSubscriptions.userId }).from(webPushSubscriptions).where(inArray(webPushSubscriptions.userId, ids))
      : [],
  ]);
  return new Set([...devices, ...browsers].map((row) => row.userId));
}

/**
 * Delivers `message` to every one of a player's devices.
 *
 * Never throws. A notification that does not arrive must not fail whatever
 * triggered it: the invite still reaches a connected friend, and the game is
 * unaffected either way.
 *
 * Until FCM and APNs credentials are uploaded to EAS (issue #44) Expo
 * accepts the request and cannot deliver it. Everything here still runs.
 */
export async function notifyUser(userId: string, message: PushMessage): Promise<void> {
  await Promise.all([notifyDevices(userId, message), notifyBrowsers(userId, message)]);
}

async function notifyBrowsers(userId: string, message: PushMessage): Promise<void> {
  const keys = vapidKeys();
  if (!keys) return;
  try {
    const targets = await db()
      .select({
        endpoint: webPushSubscriptions.endpoint,
        p256dh: webPushSubscriptions.p256dh,
        auth: webPushSubscriptions.auth,
        locale: webPushSubscriptions.locale,
      })
      .from(webPushSubscriptions)
      .where(eq(webPushSubscriptions.userId, userId));
    const dead = await sendWebPushes(targets, message, keys);
    if (dead.length > 0) await db().delete(webPushSubscriptions).where(inArray(webPushSubscriptions.endpoint, dead));
  } catch (err) {
    logger.warn({ err, userId }, "Web push failed");
  }
}

async function notifyDevices(userId: string, message: PushMessage): Promise<void> {
  try {
    const devices = await tokensFor(userId);
    if (devices.length === 0) return;

    const res = await fetch(expoPushUrl(), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(buildPushRequest(devices, message)),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    });

    if (!res.ok) {
      logger.warn({ userId, status: res.status }, "Expo push request rejected");
      return;
    }

    const body = (await res.json()) as { data?: ExpoTicket[] };
    const dead = deadTokens(devices.map((d) => d.token), body.data);

    if (dead.length > 0) {
      await db().delete(pushTokens).where(inArray(pushTokens.token, dead));
      logger.info({ userId, count: dead.length }, "Dropped push tokens Expo no longer knows");
    }
  } catch (err) {
    logger.warn({ err, userId }, "Push notification failed");
  }
}
