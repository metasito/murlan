import { lineClear, whenIdle } from "@/lib/chunk";
import { E2E_FAST, storedFlag } from "@/lib/e2eConfig";
import { E2E_SERVICE_WORKER_KEY } from "@/lib/storageKeys";

const offered = () => !__DEV__ && (!E2E_FAST || storedFlag(E2E_SERVICE_WORKER_KEY)) && "serviceWorker" in navigator;

async function register(): Promise<void> {
  if (document.readyState !== "complete") await new Promise((loaded) => window.addEventListener("load", loaded, { once: true }));
  await lineClear();
  await new Promise<void>(whenIdle);
  await navigator.serviceWorker.register("/sw.js");
  if (navigator.serviceWorker.controller) return;
  const { active } = await navigator.serviceWorker.ready;
  // What this page fetched before it had a worker: the player's own language, pictures and sounds.
  active?.postMessage(performance.getEntriesByType("resource").map(({ name }) => new URL(name).pathname));
}

export function startServiceWorker(): void {
  if (offered()) register().catch(() => {});
}

/** The next load is the server's own page, however slow the line: a page kept from an older build would be refused again. */
export async function dropServiceWorker(): Promise<void> {
  const registered = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  await registered?.unregister().catch(() => undefined);
}
