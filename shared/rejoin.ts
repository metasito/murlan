/**
 * What a refusal on the way back to a table means: `transient` when the table could not be asked, or
 * not now, so the same ask may still succeed; `verdict` when it answered.
 *
 * A code missing here has two readings, on purpose. A rejoin retries it (`rejoinEnds`): asking again
 * is harmless, and ending a rejoin sends the player to the lobby for good. Every other ask takes it as
 * the answer (`notAnAnswer`): repeating a request the server refused only delays telling the player.
 */
const REFUSALS = {
  NOT_AT_A_TABLE: "transient",
  TABLE_UNREACHABLE: "transient",
  UNKNOWN_ACTION: "transient",
  RATE_LIMITED: "transient",
  SERVER_ERROR: "transient",
  UNAUTHORIZED: "verdict",
  SEAT_RELEASED: "verdict",
  GAME_NOT_FOUND: "verdict",
  GAME_NO_LONGER_VALID: "verdict",
  INVALID_PAYLOAD: "verdict",
} as const satisfies Record<string, "transient" | "verdict">;

export type RefusalKind = (typeof REFUSALS)[keyof typeof REFUSALS];

// Own keys only: `in` would also accept "constructor" and every other prototype name.
export const refusalKind = (code: string | undefined): RefusalKind | undefined =>
  code !== undefined && Object.hasOwn(REFUSALS, code) ? REFUSALS[code as keyof typeof REFUSALS] : undefined;

export const notAnAnswer = (code: string | undefined): boolean => refusalKind(code) === "transient";

export const rejoinEnds = (code: string | undefined): boolean => refusalKind(code) === "verdict";

export const REJOIN_LIMIT = { limit: 20, windowMs: 60_000 } as const;

/** How long a seat whose player dropped mid-round waits for them before a bot takes it. */
export const DISCONNECT_GRACE_MS = 60_000;

const RETRY_SPACING_MS = [2_000, 4_000, 8_000, 15_000] as const;

/**
 * The wait before a rejoin run's `step`th re-ask, `elapsedMs` after it began, or undefined once that
 * ask's answer, due within `answerMs`, could land past the grace: the run ends then, with its notice,
 * rather than asking on while the seat goes to a bot.
 */
export function rejoinRetryIn(step: number, elapsedMs: number, answerMs: number): number | undefined {
  const wait = RETRY_SPACING_MS[Math.min(step, RETRY_SPACING_MS.length - 1)]!;
  return elapsedMs + wait + answerMs <= DISCONNECT_GRACE_MS ? wait : undefined;
}
