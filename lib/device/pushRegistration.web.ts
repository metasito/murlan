/**
 * Web push: subscribing this browser, and forgetting it again. It never asks for permission: that
 * is a tap's (webPush.web.ts), and this only keeps the server's row current for one already given.
 */
import { api } from "../query-client";
import { getLocale } from "../i18n";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const sameKey = (a: ArrayBuffer | null, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((byte, i) => byte === b[i]);

export async function registerForPush(_options?: { ask?: boolean }): Promise<void> {
  try {
    if (!supported() || Notification.permission !== "granted") return;
    const { publicKey } = await api("GET push/web");
    if (!publicKey) return;
    const key = bytes(publicKey);
    // The app registers the worker itself (serviceWorker.web.ts); where it does not, this waits for ever and nothing is sent.
    const { pushManager } = await navigator.serviceWorker.ready;
    let subscription = await pushManager.getSubscription();
    // One made under keys the server no longer signs with would refuse the new ones.
    if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const { endpoint, keys } = subscription.toJSON();
    await api("POST push/web", { body: { endpoint: endpoint!, p256dh: keys!.p256dh!, auth: keys!.auth!, locale: getLocale() } });
  } catch {
    // A browser that cannot subscribe simply does not get notifications.
  }
}

/** After a session ends however it ended: the next person at this browser must not get the last one's invites. */
export function forgetPushRegistration(): void {
  if (!supported()) return;
  void navigator.serviceWorker
    .getRegistration()
    .then((registration) => registration?.pushManager.getSubscription())
    .then((subscription) => subscription?.unsubscribe())
    .catch(() => {});
}
