import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import { send, type IntentOutcome } from "@/lib/sendIntent";
import type { Socket } from "@/lib/socket";
import { readTableHandles, storeTableHandles, type TableHandles } from "@/lib/tableHandles";
import type { WireGameState, WireRoomState } from "@/shared/protocol";
import { REJOIN_RETRY_DELAYS_MS, rejoinEnds } from "@/shared/rejoin";

// The `room:rejoin` rejections that mean the seat is gone for good (see the
// handler in server/socket/socketRooms.ts). `room:error` carries no room id, so the code is
// the only thing that separates the answer to an outstanding rejoin from an
// error about an action inside a room the player is still sitting in — and only
// the first may take the lobby down with it.
const TERMINAL_ROOM_REJOIN_CODES = new Set([
  "ROOM_NOT_FOUND",
  "NOT_IN_ROOM",
  "GAME_ALREADY_STARTED",
  "ROOM_FULL",
  "SEAT_HELD",
  "INVALID_PAYLOAD",
]);

export type RejoinVerdict = "stale" | "retrying" | "ended" | "exhausted";

export interface Rejoin {
  /**
   * Asks the server for whatever the table still holds: a live game, or a seat
   * in a waiting lobby, with the retry schedule started afresh. Returns whether
   * anything was sent — an in-progress room with no game state matches no
   * branch, and a caller waiting for a reply has to know it will never come.
   */
  attempt(): boolean;
  /** Live state arrived: nothing is outstanding, and no reply may act. */
  answered(): void;
  hold(next: Partial<TableHandles>): void;
  /** The table is gone: no handle may bring it back, and nothing is outstanding. */
  release(): void;
  /**
   * What a `game:rejoin_failed` means: `stale` when it does not answer the attempt outstanding,
   * `ended` on a verdict, `retrying` when the next step of the schedule is armed, `exhausted`
   * when the steps are spent — nothing is outstanding then, and the handles are kept.
   * `onNothingSent` runs if an armed retry finds nothing left to ask for.
   */
  failed(roomId: string | undefined, code: string | undefined, onNothingSent: () => void): RejoinVerdict;
  /**
   * Whether a `room:error` with `code` is the refusal of the outstanding `room:rejoin`. Sound only
   * because every new room request calls `cancelLobby` first: `room:error` carries no tag.
   */
  lobbyRefused(code: string | undefined): boolean;
  /** A new room request was sent: no later `room:error` answers the `room:rejoin`. */
  cancelLobby(): void;
}

/** Owns the stored handles and every outstanding rejoin; returns one object per socket. */
export function useRejoin(
  socket: Socket | null,
  userId: string,
  roomRef: RefObject<WireRoomState | null>,
  gameStateRef: RefObject<WireGameState | null>,
  seatLossRef: RefObject<"vacated" | "reclaiming" | null>
): Rejoin {
  const handlesRef = useRef<TableHandles>({ roomId: null, waitingCode: null });
  // The room id a `game:rejoin` is in flight for. The round-trip is async, so a
  // failure for an old room can land after the player has moved to another one
  // and would wipe that one out instead.
  const requestedRoomIdRef = useRef<string | null>(null);
  const rejoiningCodeRef = useRef<string | null>(null);
  const stepRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const askSeqRef = useRef(0);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = null;
  }, []);

  const hold = useCallback((next: Partial<TableHandles>) => {
    handlesRef.current = { ...handlesRef.current, ...next };
    storeTableHandles(next);
  }, []);

  const answered = useCallback(() => {
    requestedRoomIdRef.current = null;
    rejoiningCodeRef.current = null;
    stepRef.current = 0;
    clearRetryTimer();
  }, [clearRetryTimer]);

  // `ask` re-arms `schedule` on silence and `schedule`'s timer calls `ask`: one closure holds both.
  const { ask, schedule } = useMemo(() => {
    // Silence is no answer: an outcome with no code is an ack that timed out. Only the latest ask's
    // may re-arm, and a disconnected socket's is left to the `connect` handler.
    const asked = (outcome: Promise<IntentOutcome>): true => {
      const seq = ++askSeqRef.current;
      void outcome.then(({ ok, code }) => {
        if (ok || code || seq !== askSeqRef.current || !socket?.connected) return;
        if (requestedRoomIdRef.current ?? rejoiningCodeRef.current) schedule(() => {});
      });
      return true;
    };

    function ask(): boolean {
      const currentRoom = roomRef.current;
      const currentGame = gameStateRef.current;
      // A room the server calls `in_progress` is worth rejoining even with no
      // hand on this side: requiring one made the client's own copy of the deal
      // the only route into the table.
      // A seat the vote deadline gave away comes back only on the player's own press (docs/GAME-RULES.md
      // § Decisions), and the press is the fact the table is live: the rooms row reads `finished`
      // between the rounds of a running match.
      const seatLoss = seatLossRef.current;
      if (seatLoss === "vacated") return false;
      const playing = currentRoom?.status === "in_progress" || seatLoss === "reclaiming";
      if (currentRoom && ((currentGame && !currentGame.roundOver) || playing)) {
        requestedRoomIdRef.current = currentRoom.roomId;
        return asked(send(socket, "game:rejoin", { roomId: currentRoom.roomId }, { retry: false }));
      }
      const stored = handlesRef.current;
      if (!currentRoom && stored.roomId) {
        requestedRoomIdRef.current = stored.roomId;
        return asked(send(socket, "game:rejoin", { roomId: stored.roomId }, { retry: false }));
      }

      // A waiting lobby has no game to rejoin, only a seat — released the moment
      // the old socket dropped. `room:rejoin` takes it back and re-maps the new
      // socket to the room; without it the server answers no later room event.
      if (currentGame) return false;
      const waitingCode = currentRoom
        ? currentRoom.status === "waiting"
          ? currentRoom.code
          : null
        : stored.waitingCode;
      if (waitingCode) {
        rejoiningCodeRef.current = waitingCode;
        return asked(send(socket, "room:rejoin", { code: waitingCode }, { retry: false }));
      }
      return false;
    }

    function schedule(onNothingSent: () => void): boolean {
      if (retryTimerRef.current) return true;
      const delay = REJOIN_RETRY_DELAYS_MS[stepRef.current];
      if (delay === undefined) {
        requestedRoomIdRef.current = null;
        return false;
      }
      stepRef.current += 1;
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        if (!ask()) onNothingSent();
      }, delay);
      return true;
    }

    return { ask, schedule };
  }, [socket, roomRef, gameStateRef, seatLossRef]);

  const attempt = useCallback((): boolean => {
    stepRef.current = 0;
    return ask();
  }, [ask]);

  const release = useCallback(() => {
    answered();
    hold({ roomId: null, waitingCode: null });
  }, [answered, hold]);

  const failed = useCallback(
    (roomId: string | undefined, code: string | undefined, onNothingSent: () => void): RejoinVerdict => {
      if (roomId && roomId !== requestedRoomIdRef.current) return "stale";
      if (rejoinEnds(code)) return "ended";
      return schedule(onNothingSent) ? "retrying" : "exhausted";
    },
    [schedule]
  );

  const lobbyRefused = useCallback((code: string | undefined) => {
    if (!rejoiningCodeRef.current || !TERMINAL_ROOM_REJOIN_CODES.has(code ?? "")) return false;
    rejoiningCodeRef.current = null;
    return true;
  }, []);

  const cancelLobby = useCallback(() => {
    rejoiningCodeRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    readTableHandles()
      .then((stored) => {
        if (cancelled || (!stored.roomId && !stored.waitingCode)) return;
        handlesRef.current = stored;
        if (socket?.connected) attempt();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [socket, userId, attempt]);

  // The retry timer emits, and an outcome still in flight arms it: neither may outlive the socket it was set for.
  useEffect(
    () => () => {
      askSeqRef.current += 1;
      clearRetryTimer();
    },
    [socket, clearRetryTimer]
  );

  return useMemo(
    () => ({ attempt, answered, hold, release, failed, lobbyRefused, cancelLobby }),
    [attempt, answered, hold, release, failed, lobbyRefused, cancelLobby]
  );
}
