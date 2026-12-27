/**
 * Web has no push here — the game is played in a tab that is already open
 * (pushRegistration.ts) — so neither registering nor forgetting belongs
 * in the web first load the auth context is part of.
 */
export async function registerForPush(): Promise<void> {}

export function forgetPushRegistration(): void {}
