import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import { INTENT_ACK_TIMEOUT_MS, send, type IntentOutcome } from "@/lib/sendIntent";
import type { Socket } from "@/lib/socket";
import { readTableHandles, storeTableHandles, type TableHandles } from "@/lib/tableHandles";
import type { RejoinRefusal, ServerPayload, WireGameState, WireRoomState } from "@/shared/protocol";
import { DISCONNECT_GRACE_MS, notAnAnswer, rejoinEnds, rejoinRetryIn } from "@/shared/rejoin";

const MAX_TOLD_GRACE_MS = 10 * DISCONNECT_GRACE_MS;

const ANY_CODE_ANSWERS =(): boolean => false;

export type RejoinVerdict = "stale" | "retrying" | "ended" | "exhausted";

/**
 * What a `room:error` is to the lobby rejoin: its end, `gone` where that end is nothing the player was
 * looking at, a refusal already shown in this run, or news.
 */
export type RoomErrorReading = "ends" | "gone" | "told" | "tell";

const ROOM_GONE = new Set(["ROOM_NOT_FOUND", "NOT_IN_ROOM"]);

/** The schedule ran out: on `cause`, the last refusal, or with every ask unanswered when it is null. */
export type RejoinSpent = { cause: ServerPayload | null };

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
   * What a `game:rejoin_failed` means: `stale` when it names no room or not the one outstanding,
   * `ended` on a verdict, `retrying` when the next step of the schedule is armed, `exhausted`
   * when the steps are spent — nothing is outstanding then, the handles are kept, and `onSpent`
   * has been told. `onNothingSent` runs if an armed retry finds nothing left to ask for.
   */
  failed(refusal: RejoinRefusal, onNothingSent: () => void): RejoinVerdict;
  /**
   * `ends` when a `room:error` with `code` refuses the outstanding `room:rejoin` for good, `gone` when
   * it does and only a handle stored by an earlier visit had asked for that room; `told` when
   * it is a refusal that run asks again on, and the same one was already shown since the last room
   * intent. Sound only because every new room request calls `cancelLobby` first and every room intent
   * `roomIntentSent`: `room:error` carries no tag.
   */
  roomError(code: string | undefined): RoomErrorReading;
  /** A room intent other than the rejoin was sent: its refusal may share a code with the rejoin's, and is shown. */
  roomIntentSent(): void;
  /** A new room request was sent: no later `room:error` answers the `room:rejoin`. */
  cancelLobby(): void;
}

/**
 * Owns the stored handles and every outstanding rejoin; returns one object per socket. `onSpent`
 * hears when a schedule runs out, and null once an attempt, an answer or a release follows it.
 */
export function useRejoin(
  socket: Socket | null,
  userId: string,
  roomRef: RefObject<WireRoomState | null>,
  gameStateRef: RefObject<WireGameState | null>,
  seatLossRef: RefObject<"vacated" | "reclaiming" | null>,
  onSpent: (spent: RejoinSpent | null) => void,
  /** A table watched before is all that is stored. */
  onWatched: (code: string) => void
): Rejoin {
  const handlesRef = useRef<TableHandles>({ roomId: null, waitingCode: null, watchedCode: null });
  // The room id a `game:rejoin` is in flight for. The round-trip is async, so a
  // failure for an old room can land after the player has moved to another one
  // and would wipe that one out instead.
  const requestedRoomIdRef = useRef<string | null>(null);
  const rejoiningCodeRef = useRef<string | null>(null);
  const stepRef = useRef(0);
  const runStartedAtRef = useRef(0);
  const graceRef = useRef(DISCONNECT_GRACE_MS);
  const toldCodesRef = useRef(new Set<string>());
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const askSeqRef = useRef(0);
  const spentRef = useRef(false);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = null;
  }, []);

  const spend = useCallback(
    (cause: ServerPayload | null) => {
      requestedRoomIdRef.current = null;
      rejoiningCodeRef.current = null;
      spentRef.current = true;
      onSpent({ cause });
    },
    [onSpent]
  );

  const unspend = useCallback(() => {
    if (!spentRef.current) return;
    spentRef.current = false;
    onSpent(null);
  }, [onSpent]);

  const hold = useCallback((next: Partial<TableHandles>) => {
    handlesRef.current = { ...handlesRef.current, ...next };
    void storeTableHandles(next);
  }, []);

  const answered = useCallback(() => {
    requestedRoomIdRef.current = null;
    rejoiningCodeRef.current = null;
    stepRef.current = 0;
    clearRetryTimer();
    unspend();
  }, [clearRetryTimer, unspend]);

  const ask = useCallback(
    (onSilence: () => void): boolean => {
      // A disconnected socket's silence is left to the `connect` handler. `noAnswer` are the
      // refusals that count as silence: none for `game:rejoin`, whose refusals reach `failed`.
      const asked = (outcome: Promise<IntentOutcome>, noAnswer: (code: string) => boolean = ANY_CODE_ANSWERS): true => {
        const seq = ++askSeqRef.current;
        void outcome.then(({ ok, code }) => {
          if (ok || (code && !noAnswer(code)) || seq !== askSeqRef.current || !socket?.connected) return;
          if (requestedRoomIdRef.current ?? rejoiningCodeRef.current) onSilence();
        });
        return true;
      };


      const currentRoom = roomRef.current;
      const currentGame = gameStateRef.current;
      // A room the server calls `in_progress` is worth rejoining even with no
      // hand on this side: requiring one made the client's own copy of the deal
      // the only route into the table.
      // A seat the vote deadline gave away comes back only on the player's own press (docs/product/GAME-RULES.md
      // § Decisions), and the press is the fact the table is live: the rooms row reads `finished`
      // between the rounds of a running match.
      const seatLoss = seatLossRef.current;
      if (seatLoss === "vacated") return false;
      const stored = handlesRef.current;
      // The results of a finished match hold a seat too, which a rematch vote needs, and by then the
      // room reads `finished` and no handle is stored.
      const seatedHere =
        typeof currentGame?.viewerSeatIndex === "number" && (currentGame.roomId ?? currentRoom?.roomId) === currentRoom?.roomId;
      const playing =
        currentRoom?.status === "in_progress" || seatLoss === "reclaiming" || stored.roomId === currentRoom?.roomId || seatedHere;
      if (currentRoom && ((currentGame && !currentGame.roundOver) || playing)) {
        requestedRoomIdRef.current = currentRoom.roomId;
        return asked(send(socket, "game:rejoin", { roomId: currentRoom.roomId }, { retry: false }));
      }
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
        return asked(send(socket, "room:rejoin", { code: waitingCode }, { retry: false }), notAnAnswer);
      }
      return false;
    },
    [socket, roomRef, gameStateRef, seatLossRef]
  );

  const schedule = useCallback(
    (onNothingSent: () => void, cause: ServerPayload | null): boolean => {
      const arm = (nothingSent: () => void, why: ServerPayload | null): boolean => {
        if (retryTimerRef.current) return true;
        const delay = rejoinRetryIn(stepRef.current, performance.now() - runStartedAtRef.current, INTENT_ACK_TIMEOUT_MS, graceRef.current);
        if (delay === undefined) {
          spend(why);
          return false;
        }
        stepRef.current += 1;
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          if (!ask(() => arm(() => {}, null))) nothingSent();
        }, delay);
        return true;
      };
      return arm(onNothingSent, cause);
    },
    [ask, spend]
  );

  const attempt = useCallback((): boolean => {
    stepRef.current = 0;
    runStartedAtRef.current = performance.now();
    graceRef.current = DISCONNECT_GRACE_MS;
    toldCodesRef.current = new Set();
    unspend();
    return ask(() => schedule(() => {}, null));
  }, [ask, schedule, unspend]);

  const release = useCallback(() => {
    answered();
    hold({ roomId: null, waitingCode: null, watchedCode: null });
  }, [answered, hold]);

  const failed = useCallback(
    (refusal: RejoinRefusal, onNothingSent: () => void): RejoinVerdict => {
      if (!refusal.roomId || refusal.roomId !== requestedRoomIdRef.current) return "stale";
      if (rejoinEnds(refusal.code)) return "ended";
      const { graceMs } = refusal;
      if (typeof graceMs === "number" && Number.isFinite(graceMs) && graceMs > 0) {
        graceRef.current = graceMs <= MAX_TOLD_GRACE_MS ? graceMs : DISCONNECT_GRACE_MS;
      }
      return schedule(onNothingSent, refusal) ? "retrying" : "exhausted";
    },
    [schedule]
  );

  const roomError = useCallback((code: string | undefined): RoomErrorReading => {
    if (!rejoiningCodeRef.current) return "tell";
    if (rejoinEnds(code)) {
      rejoiningCodeRef.current = null;
      return !roomRef.current && ROOM_GONE.has(code!) ? "gone" : "ends";
    }
    if (!code || !notAnAnswer(code)) return "tell";
    if (toldCodesRef.current.has(code)) return "told";
    toldCodesRef.current.add(code);
    return "tell";
  }, [roomRef]);

  const roomIntentSent = useCallback(() => {
    toldCodesRef.current = new Set();
  }, []);

  const cancelLobby = useCallback(() => {
    rejoiningCodeRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    readTableHandles()
      .then((stored) => {
        if (cancelled) return;
        if (!stored.roomId && !stored.waitingCode) {
          if (stored.watchedCode && !roomRef.current && !gameStateRef.current) onWatched(stored.watchedCode);
          return;
        }
        handlesRef.current = stored;
        if (socket?.connected) attempt();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [socket, userId, attempt, onWatched, roomRef, gameStateRef]);

  // The retry timer emits, and an outcome still in flight arms it: neither may outlive the socket it was set for.
  useEffect(
    () => () => {
      askSeqRef.current += 1;
      clearRetryTimer();
    },
    [socket, clearRetryTimer]
  );

  return useMemo(
    () => ({ attempt, answered, hold, release, failed, roomError, roomIntentSent, cancelLobby }),
    [attempt, answered, hold, release, failed, roomError, roomIntentSent, cancelLobby]
  );
}
