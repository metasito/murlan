/** A tapped web push is followed by the service worker (public/sw.js), so the page has no tap to follow. */
export function followInviteTaps(): () => void {
  return () => {};
}
