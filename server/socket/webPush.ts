// The browser half of a push, with no database in it (server/socket/push.ts holds the rows).
import { sendNotification } from "web-push";
import { ROOM_CODE_LENGTH } from "../../shared/roomCode.ts";
import { logger } from "../shared/logger.ts";
import { OUTBOUND_TIMEOUT_MS } from "../http/outbound.ts";
import { renderBody, type PushMessage } from "./pushShape.ts";

/** An invite older than this names a table that has most likely started without the friend. */
const TTL_SECONDS = 60 * 60;
/** What a push service answers for a subscription that will never deliver again. */
const GONE = [404, 410];

export interface WebPushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
  locale: string;
}

/**
 * The keys that switch this channel on, or null: a server without them boots and sends nothing.
 * Read per call, never required at boot (server/http/bootEnv.ts).
 */
export function vapidKeys(env: Record<string, string | undefined> = process.env) {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = env;
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: subject || "mailto:support@murlanroyale.com" };
}

/** What a browser subscribes with. Null too where the deploy retired the service worker, which is what would receive. */
export function webPushPublicKey(env: Record<string, string | undefined> = process.env): string | null {
  return env.WEB_SERVICE_WORKER === "off" ? null : (vapidKeys(env)?.publicKey ?? null);
}

/** Sends to every subscription, and answers the endpoints that are gone for good. Never throws. */
export async function sendWebPushes(
  targets: WebPushTarget[],
  message: PushMessage,
  vapidDetails: NonNullable<ReturnType<typeof vapidKeys>>,
  send: typeof sendNotification = sendNotification
): Promise<string[]> {
  const room = message.data?.roomCode?.toUpperCase();
  const code = room?.length === ROOM_CODE_LENGTH ? room : undefined;
  const dead: string[] = [];
  await Promise.all(
    targets.map(async ({ endpoint, p256dh, auth, locale }) => {
      const payload = JSON.stringify({
        title: message.title,
        body: renderBody(message, locale),
        ...(code && { tag: code, url: `/join/${code}` }),
      });
      try {
        await send({ endpoint, keys: { p256dh, auth } }, payload, {
          vapidDetails,
          TTL: TTL_SECONDS,
          urgency: "high",
          timeout: OUTBOUND_TIMEOUT_MS,
          // A second invite to the same room replaces the first while the device is unreachable.
          ...(code && { topic: code }),
        });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status !== undefined && GONE.includes(status)) dead.push(endpoint);
        // Never the error itself: it carries the endpoint, which is the permission to push to that browser.
        else logger.warn({ status, reason: (err as Error).message }, "Web push failed");
      }
    })
  );
  return dead;
}
