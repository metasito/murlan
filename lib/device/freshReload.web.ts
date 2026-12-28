import { reloadAppAsync } from "expo";

/** Lets go of the service worker first, so the next load is the server's own page, however slow the line: a kept page would lead back to where this one failed. */
export async function reloadFresh(): Promise<void> {
  const registered = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  await registered?.unregister().catch(() => undefined);
  await reloadAppAsync();
}
