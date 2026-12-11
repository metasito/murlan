// server/game/presenceAnswer.ts — what a `Presence` answer lets a caller do. Null is an account on a
// peer not confirmed up: killed and not yet swept, or live between subscriptions.

/** Spared a grace, or shown an invite, only when confirmed: null arms the grace and sends the push. */
export function confirmedThere(answer: boolean | null | undefined): boolean {
  return answer === true;
}

/** A seat is released only on a definite false: on null the player may still be at the table. */
export function knownAway(answer: boolean | null | undefined): boolean {
  return answer === false;
}
