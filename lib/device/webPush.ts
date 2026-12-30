// What the Friends screen offers about web push. A phone's own build has nothing to offer: it asks
// for its notifications itself (pushRegistration.ts).

/** "ask": a tap may ask for permission. "install": this iPhone or iPad gets pushes only as a Home Screen app. */
export type PushOffer = "ask" | "install" | null;

export async function pushOffer(): Promise<PushOffer> {
  return null;
}

export async function askForPush(): Promise<void> {}
