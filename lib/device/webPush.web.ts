import { api } from "../query-client";
import { registerForPush } from "./pushRegistration";
import type { PushOffer } from "./webPush";

export type { PushOffer };

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** An iPad asks for the desktop page, so it says Macintosh and is told apart by its touch screen. */
const appleTouch = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export async function pushOffer(): Promise<PushOffer> {
  try {
    if (!(await api("GET push/web")).publicKey) return null;
    if (supported()) return Notification.permission === "default" ? "ask" : null;
    // Safari has no PushManager outside a Home Screen app; inside one, its absence is a system too old.
    return appleTouch() && !window.matchMedia("(display-mode: standalone)").matches ? "install" : null;
  } catch {
    return null;
  }
}

/** From a tap only, and asked before anything is awaited: Safari forgets the tap across a request. */
export async function askForPush(): Promise<void> {
  if (supported() && (await Notification.requestPermission()) === "granted") await registerForPush();
}
