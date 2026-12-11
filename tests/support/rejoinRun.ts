// Loaded by `node --test` and jest alike: no `@/` alias, and the `.ts` specifier Node's loader needs.
import { INTENT_ACK_TIMEOUT_MS } from "../../lib/sendIntent.ts";
import { rejoinRetryIn } from "../../shared/rejoin.ts";

/** The waits of a rejoin run whose every ask is answered, never with live state, `answerMs` after it is sent. */
export function rejoinRun(answerMs = 0): number[] {
  const waits: number[] = [];
  let elapsed = answerMs;
  for (;;) {
    const wait = rejoinRetryIn(waits.length, elapsed, INTENT_ACK_TIMEOUT_MS);
    if (wait === undefined) return waits;
    waits.push(wait);
    elapsed += wait + answerMs;
  }
}

/** A run whose every ask goes unanswered: each waits out its ack. */
export const unansweredRun = (): number[] => rejoinRun(INTENT_ACK_TIMEOUT_MS);
