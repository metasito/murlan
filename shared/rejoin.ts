/**
 * What a refusal on the way back to a table, or of any intent, means:
 * - `transient`: nothing was applied and the same ask may still succeed, so any ask is sent again;
 * - `repeatable`: not an answer either, but sent again only by an ask that is safe to repeat (a rejoin).
 *   An intent takes it as the answer: a SERVER_ERROR may have come after part of it was applied, and
 *   nothing dedupes a thrown attempt; a RATE_LIMITED came with a notice the player has already seen;
 * - `verdict`: the server answered, and a rejoin, `game:` or `room:`, ends on it.
 *
 * A code missing here has two readings, on purpose. A rejoin retries it (`rejoinEnds`): asking again
 * is harmless, and ending a rejoin sends the player to the lobby for good. Every other ask takes it as
 * the answer (`notAnAnswer`): repeating a request the server refused only delays telling the player.
 */
const REFUSALS = {
  NOT_AT_A_TABLE: "transient",
  TABLE_UNREACHABLE: "transient",
  UNKNOWN_ACTION: "transient",
  RATE_LIMITED: "repeatable",
  SERVER_ERROR: "repeatable",
  UNAUTHORIZED: "verdict",
  SEAT_RELEASED: "verdict",
  GAME_NOT_FOUND: "verdict",
  GAME_NO_LONGER_VALID: "verdict",
  INVALID_PAYLOAD: "verdict",
  ROOM_NOT_FOUND: "verdict",
  NOT_IN_ROOM: "verdict",
  GAME_ALREADY_STARTED: "verdict",
  ROOM_FULL: "verdict",
  SEAT_HELD: "verdict",
  SEATED_ELSEWHERE: "verdict",
} as const satisfies Record<string, "transient" | "repeatable" | "verdict">;

export type RefusalKind = (typeof REFUSALS)[keyof typeof REFUSALS];

// Own keys only: `in` would also accept "constructor" and every other prototype name.
export const refusalKind = (code: string | undefined): RefusalKind | undefined =>
  code !== undefined && Object.hasOwn(REFUSALS, code) ? REFUSALS[code as keyof typeof REFUSALS] : undefined;

/** For an ask that is safe to repeat. */
export const notAnAnswer = (code: string | undefined): boolean => {
  const kind = refusalKind(code);
  return kind === "transient" || kind === "repeatable";
};

/** For an intent, which may not be safe to repeat. */
export const resendIntent = (code: string | undefined): boolean => refusalKind(code) === "transient";

export const rejoinEnds = (code: string | undefined): boolean => refusalKind(code) === "verdict";

export const REJOIN_LIMIT = { limit: 20, windowMs: 60_000 } as const;

/** How long a seat whose player dropped mid-round waits for them before a bot takes it. */
export const DISCONNECT_GRACE_MS = 60_000;

const RETRY_SPACING_MS = [2_000, 4_000, 8_000, 15_000] as const;

/**
 * The wait before a rejoin run's `step`th re-ask, `elapsedMs` after the run began, or undefined once
 * that ask's answer, due within `answerMs`, could land more than `graceMs` after the run began. The
 * client never learns when the server's grace started, so this bounds the run, not the grace.
 */
export function rejoinRetryIn(step: number, elapsedMs: number, answerMs: number, graceMs: number): number | undefined {
  const wait = RETRY_SPACING_MS[Math.min(step, RETRY_SPACING_MS.length - 1)]!;
  return elapsedMs + wait + answerMs <= graceMs ? wait : undefined;
}
