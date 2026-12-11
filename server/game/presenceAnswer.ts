// server/game/presenceAnswer.ts — what a `Presence` answer lets a caller do. Null is an account on a
// peer not confirmed up: killed and not yet swept, or live between subscriptions.
import { INSTANCE_TTL_MS } from "../store/presence.ts";
import { arm, clear, stillArmed, type TimerKind } from "./gameTimers.ts";
import { track } from "../shared/inFlight.ts";

/** Spared a grace, or shown an invite, only when confirmed: null arms the grace and sends the push. */
export function confirmedThere(answer: boolean | null | undefined): boolean {
  return answer === true;
}

/** A seat is released only on a definite false: on null the player may still be at the table. */
export function knownAway(answer: boolean | null | undefined): boolean {
  return answer === false;
}

/** A killed peer's entries stop reading as live within its liveness TTL, so null is asked again after it. */
const ASK_AGAIN_MS = INSTANCE_TTL_MS;

/** Each grace whose read is in flight, by the entry it armed to hold the seat meanwhile. */
const reading = new Map<string, object | undefined>();

/** Whether this grace is waiting on its read: an answer begun before a new drop says nothing of it. */
export function asking(kind: TimerKind, key: string): boolean {
  return stillArmed(kind, key, reading.get(`${kind}:${key}`));
}

/**
 * Holds a seat for `ms`, then asks whether its player is back at the table: true is `back`, false
 * `away`, and null asks again after ASK_AGAIN_MS. The grace stays armed through the read, so a
 * rejoin meanwhile clears it and the answer goes unused.
 */
export function armSeatAsking(
  kind: TimerKind,
  key: string,
  ms: number,
  ask: () => Promise<boolean | null>,
  settle: { back: () => Promise<void>; away: () => Promise<void>; failed: (err: unknown) => void }
): void {
  const expire = () => {
    const held = arm(kind, key, ASK_AGAIN_MS, expire);
    const id = `${kind}:${key}`;
    reading.set(id, held);
    void track((async () => {
      try {
        const answer = await ask();
        if (reading.get(id) === held) reading.delete(id);
        if (answer === null || !stillArmed(kind, key, held)) return;
        clear(kind, key);
        await (answer ? settle.back() : settle.away());
      } catch (err) {
        if (reading.get(id) === held) reading.delete(id);
        settle.failed(err);
      }
    })());
  };
  arm(kind, key, ms, expire);
}
