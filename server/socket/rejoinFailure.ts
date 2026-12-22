import { payload } from "../shared/payload.ts";
import type { RejoinRefusal } from "../../shared/protocol.ts";
import { disconnectGraceMs } from "../game/gameTimers.ts";

type RejoinCode =
  | "TABLE_UNREACHABLE"
  | "UNKNOWN_ACTION"
  | "RATE_LIMITED"
  | "UNAUTHORIZED"
  | "SEAT_RELEASED"
  | "SEATED_ELSEWHERE"
  | "NO_LIVE_GAME"
  | "GAME_NO_LONGER_VALID"
  | "INVALID_PAYLOAD"
  | "SERVER_ERROR";

/**
 * What the client is told when a rejoin fails, keyed by the refusal the owning
 * instance gave. `game:rejoin_failed` is the only failure the client's rejoin
 * handling listens for, and `roomId` stays top-level because its stale-reply
 * guard matches on it.
 */
const REJOIN_FAILURE: Record<RejoinCode, ReturnType<typeof payload>> = {
  UNAUTHORIZED: payload("UNAUTHORIZED"),
  SEAT_RELEASED: payload("SEAT_RELEASED"),
  SEATED_ELSEWHERE: payload("SEATED_ELSEWHERE"),
  NO_LIVE_GAME: payload("GAME_NOT_FOUND"),
  GAME_NO_LONGER_VALID: payload("GAME_NO_LONGER_VALID"),
  INVALID_PAYLOAD: payload("INVALID_PAYLOAD"),
  TABLE_UNREACHABLE: payload("TABLE_UNREACHABLE"),
  UNKNOWN_ACTION: payload("TABLE_UNREACHABLE"),
  RATE_LIMITED: payload("RATE_LIMITED"),
  SERVER_ERROR: payload("SERVER_ERROR"),
};

// Own keys only: `in` would also accept "constructor" and every other prototype name.
export const isRejoinCode = (code: string): code is RejoinCode => Object.hasOwn(REJOIN_FAILURE, code);

export const rejoinCode = (code: string): RejoinCode => (isRejoinCode(code) ? code : "SERVER_ERROR");

export function rejoinFailure(code: string, roomId: unknown): ReturnType<typeof payload> & RejoinRefusal {
  return {
    ...REJOIN_FAILURE[rejoinCode(code)],
    roomId: typeof roomId === "string" ? roomId : undefined,
    graceMs: disconnectGraceMs(),
  };
}
