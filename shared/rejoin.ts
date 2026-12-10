export const NOT_AN_ANSWER: ReadonlySet<string> = new Set(["TABLE_UNREACHABLE", "UNKNOWN_ACTION", "RATE_LIMITED", "SERVER_ERROR"]);

const VERDICTS: ReadonlySet<string> = new Set([
  "UNAUTHORIZED",
  "SEAT_RELEASED",
  "GAME_NOT_FOUND",
  "GAME_NO_LONGER_VALID",
  "INVALID_PAYLOAD",
]);

export function rejoinEnds(code: string | undefined): boolean {
  return code !== undefined && VERDICTS.has(code);
}

export const REJOIN_LIMIT = { limit: 20, windowMs: 60_000 } as const;

export const REJOIN_RETRY_DELAYS_MS: readonly number[] = [2_000, 4_000, 8_000, 15_000, 15_000, 15_000];
