// server/game/presenceAnswer.ts — what a `Presence` answer lets a caller do. Null is an account on a
// peer not confirmed up: killed and not yet swept, or live between subscriptions.
import { INSTANCE_TTL_MS } from "../store/presence.ts";

/** Spared a grace, or shown an invite, only when confirmed: null arms the grace and sends the push. */
export function confirmedThere(answer: boolean | null | undefined): boolean {
  return answer === true;
}

/** A seat is released only on a definite false: on null the player may still be at the table. */
export function knownAway(answer: boolean | null | undefined): boolean {
  return answer === false;
}

/** A killed peer's entries stop reading as live within its liveness TTL, so null is asked again after it. */
export const ASK_AGAIN_MS = INSTANCE_TTL_MS;

/** A grace that runs out on null is neither kept for good nor released: it asks again after ASK_AGAIN_MS. */
export function askAgain(answer: boolean | null): boolean {
  return answer === null;
}
