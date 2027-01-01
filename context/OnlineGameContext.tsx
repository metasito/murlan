import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  useMemo,
  ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SESSION_REPLACED, useInvites, useSocketConnection } from "@/context/SocketContext";
import { learnFigures } from "@/lib/chosenFigures";
import { reconnectSocket } from "@/lib/socket";
import { useNotification, type NotificationData } from "@/context/NotificationContext";
import { awaySummaryNotice } from "@/context/awaySummary";
import { t, translateServerPayload, useTranslation, type ServerPayload } from "@/lib/i18n";
import { Reading } from "@/lib/theme";
import { notAnAnswer, resendIntent } from "@/shared/rejoin";
import { send, undelivered, type IntentEvent, type IntentOutcome, type SendArgs } from "@/lib/sendIntent";
import { DEFAULT_MATCH_LENGTH, firstTargetFor } from "@/lib/game/gameEngine";
import {
  roundOverSchema,
  gameStateSchema,
  roomStateSchema,
  turnDeadlineSchema,
  type StateOrder,
  type TurnClock,
  type TurnDeadline,
  type VoteState,
  type WireGameState,
  type WireRoomState,
  type RatingAfter,
  type ServerToClientEvents,
  type RejoinRefusal,
  type AwaySummary,
  type Speaker,
} from "@/shared/protocol";
import { requireUpdate } from "@/lib/updateRequired";
import { reportError } from "@/lib/errorReporting";
import type { EntrySource } from "@/context/onlineRouting";
import { clearReactions, pushReaction } from "@/lib/reactions";
import { joinCode } from "@/lib/deepLink";
import { handlesFor } from "@/lib/tableHandles";
import { useRejoin, type RejoinSpent } from "@/context/useRejoin";
import { isPhrase, type Phrase, type Reaction } from "@/shared/reactions";
import { orderOf, reaches, supersedes } from "@/shared/stateOrder";
import type { LastMove, MatchLength } from "@/lib/game/gameEngine";
import { moveSince } from "@/lib/game/moves";
import type { MatchVerdict } from "@/lib/game/matchState";
import {
  exchangeAnnouncementOf,
  type ExchangeAnnounceData,
} from "@/lib/game/sharedGameFlow";
import { useExchangeAnnouncement } from "@/context/useExchangeAnnouncement";
import type { BotPersonalityId } from "@/lib/game/botPersonalities";
import { markStale, stale } from "@/lib/queries";
import { trickSeen, type TrickSeen } from "@/lib/table/standingPass";
import { useOwnLink } from "@/lib/useOwnLink";
import { gameErrorText } from "@/components/table/spokenLabels";
import { linkPill, type LinkPill, type OwnLink } from "@/lib/ownLink";
import { turnLagAutoPassed } from "@/lib/diagnostics";

/** How many tables a client remembers the order of, and how many it remembers leaving. */
const TABLES_REMEMBERED = 8;

/** How often a match not begun is asked for again: inside the ten asks to watch a minute the server takes. */
const WATCH_AGAIN_MS = 10_000;

function forgetOldest(tables: Map<string, unknown>): void {
  for (const roomId of tables.keys()) {
    if (tables.size <= TABLES_REMEMBERED) return;
    tables.delete(roomId);
  }
}

export type RoomState = WireRoomState;

export type RematchVoteState = VoteState;

/** The running match, as the server reports it. */
export interface OnlineMatchState extends MatchVerdict {
  /** Rounds decided on this match so far. */
  roundsPlayed: number;
  /** Once the match is over, whether a rematch may follow: false when it closed unscored, by vote or voided. */
  continues: boolean;
}

const INITIAL_MATCH: OnlineMatchState = {
  target: firstTargetFor(4, DEFAULT_MATCH_LENGTH),
  length: DEFAULT_MATCH_LENGTH,
  roundsPlayed: 0,
  over: false,
  winners: [],
  isDraw: false,
  continues: false,
};

/** Whoever walked out, and from which seat. */
export type SeatLeft = Parameters<ServerToClientEvents["game:player_left"]>[0];

/** Why a match ended with nothing counted. */
const ENDS_UNCOUNTED: ReadonlySet<string> = new Set(["MATCH_ENDED_BY_AGREEMENT"]);

/** The table as `game:round_over` leaves it: the server scores the round the last opponent walks out of without sending its last state. */
const finishedTable = (dealt: WireGameState, finishingOrder: string[]): WireGameState => ({
  ...dealt,
  roundOver: true,
  exchangePhase: undefined,
  finishingOrder,
  players: dealt.players.map((p) => ({ ...p, finishPosition: finishingOrder.indexOf(p.id) + 1 || undefined })),
});

/** Another seat dropping (`back: false`) or returning; worded where it is shown. */
export type ReconnectNotice = { payload: ServerPayload; back: boolean };

/**
 * A server refusal, and the surface it answered: the table once dealt, else the room once held, else
 * the lobby. `seq` is new per event, so the same words arriving twice are two changes.
 */
export type ServerNotice = {
  payload: ServerPayload;
  seq: number;
  surface: "lobby" | "room" | "table";
  openingCard: WireGameState["openingCard"];
};

/** A refusal as one surface shows it, in the language on screen. */
export type ServerError = { text: string; seq: number };

/** The vote deadline gave the viewer's seat to a bot; `reclaiming` once a rejoin for it is outstanding. */
export type SeatLoss = "vacated" | "reclaiming";

/** A seat in the way of another: one this client is at, or in a running match only the server named. */
export type SeatHeld = { at: "match" | "room" } | { at: "elsewhere"; roomId: string };

/** `claims`: it asks for a seat, so the server gives up a waiting one once the new one is certain. */
type TableRequest = { claims: boolean; ask: () => Promise<IntentOutcome> };

const isWatched = (state: WireGameState | null): boolean => state?.viewerSeatIndex === null;

interface OnlineGameContextValue {
  room: RoomState | null;
  gameState: WireGameState | null;
  connected: boolean;
  error: ServerNotice | null;
  /** Who walked out of a table nobody is left at, until the viewer leaves it too. */
  playerLeft: SeatLeft | null;
  rejoinFailed: boolean;
  reconnectNotice: ReconnectNotice | null;
  mySeatIndex: number;
  /** The acting seat's remaining AFK window, as the server measured it at sending. */
  turnRemainingMs: number;
  /** Opaque: changes whenever the server re-arms, so the clock restarts. */
  turnDeadlineMs: number | undefined;
  entrySource: EntrySource;
  rematchVoteState: RematchVoteState | null;
  /** Votes to end the match outright, once a seat has been vacated. */
  endMatchVoteState: RematchVoteState | null;
  /** Seats mid disconnect grace, by seat — the countdown for the whole 60 s window. */
  disconnectedSeats: Record<number, { seconds: number; resetKey: string }>;
  /** How many times the server has passed the viewer's turn for them. */
  autoPassed: number;
  /** The trick on the table, told from the next by every state received: one that overtakes another is never drawn after it. */
  trickId: number;
  /** The table handed the viewer's own seat to a bot while they were still here; only `reclaimSeat` takes it back. */
  leftTable: SeatLoss | null;
  /** Asks for that seat back through the one rejoin path; a press while one is in flight sends nothing. */
  reclaimSeat: () => void;
  cumulativeScores: Record<string, number>;
  /** What the round just played awarded, by engine player id. */
  placementPoints: Record<string, number>;
  /** Whether `game:round_over` has scored the round `gameState` shows: its `game:state` arrives first. */
  placementPointsCurrent: boolean;
  /** What the round just played did to each seat's rating, by user id. Empty when the round rated nobody. */
  ratingDeltas: Record<string, number>;
  /** Whether the round just played wrote a `GET stats/history` row — a bot-majority table writes none. */
  roundRecorded: boolean;
  /** Each rated seat's standing after the round just played, by user id; empty when it rated nobody. */
  ratingsAfter: Record<string, RatingAfter>;
  /** The achievements the viewer has unlocked since the last deal. */
  unlocked: readonly string[];
  matchState: OnlineMatchState;
  exchangeAnnouncing: boolean;
  exchangeAnnounceData: ExchangeAnnounceData | null;
  createRoom: (gameMode: "free_for_all" | "teams", maxPlayers: number) => void;
  /** Settles on the server's answer, or on giving up waiting for one; `null` when the code is not one. */
  joinRoom: (code: string) => Promise<IntentOutcome | null>;
  /** Watch a table without taking a seat. */
  spectateRoom: (code: string) => void;
  /** The room asked to watch has not begun its match: it is asked for again until it has. */
  watchWaits: boolean;
  stopWatchWait: () => void;
  /** True while watching. No seat, no actions, every hand hidden. */
  isSpectator: boolean;
  /** Whether a table's state has arrived: `gameState !== null`, without waking on every move. */
  hasGame: boolean;
  leaveRoom: (to?: "menu") => void;
  /** Whether the last table was left for the menu. */
  toMenu: boolean;
  /** The seat standing in the way of the table last asked for, until one of the three below answers it. */
  seatElsewhere: SeatHeld | null;
  /** Goes back to the table the server named. */
  returnToSeat: () => void;
  /** Gives that seat up, and asks for the table it stood in the way of. */
  leaveSeatElsewhere: () => void;
  dismissSeatElsewhere: () => void;
  /** Settles false only when the request provably never left the device; true when the server may be matching. */
  quickmatch: (maxPlayers: number, gameMode: "free_for_all" | "teams") => Promise<boolean>;
  /** Host-only: whether the matcher may seat strangers into the empty seats. */
  setRoomVisibility: (visibility: "public" | "private") => void;
  startGame: (opts?: {
    fillWithBots?: boolean;
    botPersonality?: BotPersonalityId;
    matchLength?: MatchLength;
  }) => void;
  /** Vote for the next round or match, or withdraw that vote. */
  voteRematch: (wants?: boolean) => void;
  /**
   * Vote to end the match outright, or withdraw that vote — offered only
   * once a seat has been vacated.
   */
  voteToEndMatch: (wants: boolean) => void;
  playCards: (cardIds: string[]) => void;
  /** Whether the server took it. `expected` is the move it answers: a table gone past it since is sent nothing. */
  pass: (expected?: LastMove) => Promise<boolean>;
  giveExchangeCard: (cardId: string) => void;
  acknowledgeExchange: () => void;
  sendReaction: (emoji: Reaction) => void;
  sendPhrase: (phrase: Phrase) => void;
  /** Clears the standing refusal only while it is still the one numbered `seq`. */
  clearError: (seq: number) => void;
  clearPlayerLeft: () => void;
  /**
   * Consumes the bounce back to the lobby. `rejoinFailed` stays true until the
   * screen that acts on it says so, and nothing else clears it — left latched
   * it would eject the player from the next table they open, spectated or
   * played.
   */
  clearRejoinFailed: () => void;
  /** Drops whatever backoff the socket is in and connects now; the `connect` handler rejoins as on any reconnect. */
  retryConnection: () => void;
  /** The viewer's own link as the table shows it (`lib/ownLink.ts`). */
  ownLink: OwnLink;
  /** What the connection pill says, the viewer's own link outranking another seat's return. */
  pill: LinkPill | null;
}

/**
 * One context per slice, so a field change wakes only the screens reading that
 * slice. The turn clock is what makes that worth having: `armTurn` re-arms it
 * after every state change, every rejoin and every disconnect, and every online
 * screen the router holds mounted reads one of these contexts.
 *
 * `Pick` rather than six hand-written interfaces: the field names stay declared
 * once, and a field added to the surface has to be placed in a slice to be
 * reachable (`tests/ui-rules/contextSlices.test.ts`).
 */
type ConnectionSlice = Pick<
  OnlineGameContextValue,
  | "connected"
  | "error"
  | "reconnectNotice"
  | "playerLeft"
  | "rejoinFailed"
  | "clearError"
  | "clearPlayerLeft"
  | "clearRejoinFailed"
  | "retryConnection"
  | "ownLink"
  | "pill"
>;
type RoomSlice = Pick<
  OnlineGameContextValue,
  | "room"
  | "entrySource"
  | "isSpectator"
  | "hasGame"
  | "createRoom"
  | "joinRoom"
  | "spectateRoom"
  | "watchWaits"
  | "stopWatchWait"
  | "leaveRoom"
  | "toMenu"
  | "seatElsewhere"
  | "returnToSeat"
  | "leaveSeatElsewhere"
  | "dismissSeatElsewhere"
  | "quickmatch"
  | "setRoomVisibility"
  | "startGame"
>;
type TableSlice = Pick<
  OnlineGameContextValue,
  | "gameState"
  | "mySeatIndex"
  | "playCards"
  | "pass"
  | "sendReaction"
  | "sendPhrase"
  | "disconnectedSeats"
  | "autoPassed"
  | "trickId"
  | "leftTable"
  | "reclaimSeat"
>;
type TurnClockSlice = Pick<OnlineGameContextValue, "turnRemainingMs" | "turnDeadlineMs">;
type MatchSlice = Pick<
  OnlineGameContextValue,
  | "matchState"
  | "cumulativeScores"
  | "placementPoints"
  | "placementPointsCurrent"
  | "ratingDeltas"
  | "roundRecorded"
  | "ratingsAfter"
  | "unlocked"
  | "rematchVoteState"
  | "endMatchVoteState"
  | "voteRematch"
  | "voteToEndMatch"
>;
type ExchangeSlice = Pick<
  OnlineGameContextValue,
  "exchangeAnnouncing" | "exchangeAnnounceData" | "giveExchangeCard" | "acknowledgeExchange"
>;

function sliceContext<T>(hookName: string) {
  const Context = createContext<T | null>(null);
  function useSlice(): T {
    const value = useContext(Context);
    if (!value) throw new Error(`${hookName} must be used within OnlineGameProvider`);
    return value;
  }
  return [Context, useSlice] as const;
}

const [ConnectionContext, useOnlineConnection] = sliceContext<ConnectionSlice>("useOnlineConnection");
const [RoomContext, useOnlineRoom] = sliceContext<RoomSlice>("useOnlineRoom");
const [TableContext, useOnlineTable] = sliceContext<TableSlice>("useOnlineTable");
const [TurnClockContext, useOnlineTurnClock] = sliceContext<TurnClockSlice>("useOnlineTurnClock");
const [MatchContext, useOnlineMatch] = sliceContext<MatchSlice>("useOnlineMatch");
const [ExchangeContext, useOnlineExchange] = sliceContext<ExchangeSlice>("useOnlineExchange");

export {
  useOnlineConnection,
  useOnlineRoom,
  useOnlineTable,
  useOnlineTurnClock,
  useOnlineMatch,
  useOnlineExchange,
};

/** The standing refusal if it answered `surface`, worded at render so a language switch reaches it. */
export function useServerError(surface: ServerNotice["surface"]): ServerError | null {
  const { error } = useOnlineConnection();
  const { t } = useTranslation();
  return useMemo(
    () =>
      error?.surface === surface ? { text: gameErrorText(error.payload, error.openingCard, t), seq: error.seq } : null,
    [error, surface, t]
  );
}

export type { TurnDeadline };

const NO_TURN_DEADLINE: TurnClock = { turnRemainingMs: 0 };

export function OnlineGameProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const { showNotification, withdrawNotification, notifyError } = useNotification();
  const qc = useQueryClient();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [gameState, setGameState] = useState<WireGameState | null>(null);
  const [error, setError] = useState<ServerNotice | null>(null);
  const errorSeqRef = useRef(0);
  const [playerLeft, setPlayerLeft] = useState<SeatLeft | null>(null);
  const [entrySource, setEntrySource] = useState<EntrySource>(null);
  const [toMenu, setToMenu] = useState(false);
  const [rematchVoteState, setRematchVoteState] = useState<RematchVoteState | null>(null);
  const [endMatchVoteState, setEndMatchVoteState] = useState<RematchVoteState | null>(null);
  /** Seats mid disconnect grace, by seat — the countdown for the whole 60 s window. */
  const [disconnectedSeats, setDisconnectedSeats] = useState<
    Record<number, { seconds: number; resetKey: string }>
  >({});
  const [autoPassed, setAutoPassed] = useState(0);
  const [trickId, setTrickId] = useState(0);
  const trickRef = useRef<TrickSeen | null>(null);
  const [cumulativeScores, setCumulativeScores] = useState<Record<string, number>>({});
  const [placementPoints, setPlacementPoints] = useState<Record<string, number>>({});
  const [placementPointsCurrent, setPlacementPointsCurrent] = useState(false);
  /** What the round just played did to each seat's ladder rating, by user id. */
  const [ratingDeltas, setRatingDeltas] = useState<Record<string, number>>({});
  const [roundRecorded, setRoundRecorded] = useState(false);
  const [ratingsAfter, setRatingsAfter] = useState<Record<string, RatingAfter>>({});
  const [unlocked, setUnlocked] = useState<readonly string[]>([]);
  const [matchState, setMatchState] = useState<OnlineMatchState>(INITIAL_MATCH);
  const [rejoinFailed, setRejoinFailed] = useState(false);
  const [leftTable, setLeftTableState] = useState<SeatLoss | null>(null);
  // The rejoin decision reads it outside render, from socket handlers and its retry timer.
  const seatLossRef = useRef<SeatLoss | null>(null);
  const setLeftTable = useCallback((next: SeatLoss | null) => {
    seatLossRef.current = next;
    setLeftTableState(next);
  }, []);

  const {
    announcing: exchangeAnnouncing,
    data: exchangeAnnounceData,
    announce,
    end: acknowledgeExchange,
  } = useExchangeAnnouncement(gameState?.exchangePhase !== undefined);
  const [reconnectNotice, setReconnectNotice] = useState<ReconnectNotice | null>(null);
  const [isSpectator, setIsSpectator] = useState(false);
  const [seatElsewhere, setSeatElsewhere] = useState<SeatHeld | null>(null);
  /** The last table asked for, asked for again once the seat in its way is given up. */
  const seatRequestRef = useRef<TableRequest | null>(null);
  /** The table watched, asked for again on every connect; with none on screen, the one asked for. */
  const watchRef = useRef<{ code: string } | null>(null);
  /** The ask to watch still unanswered: `watchRef` itself when the table on screen is asked for again. */
  const watchAskRef = useRef<{ code: string } | null>(null);

  /** The code of a table watched before this provider mounted, to be watched again. */
  const [watchedBefore, setWatchedBefore] = useState<string | null>(null);
  /** The ask out is that one's, which the player did not make: its refusal is not theirs to read. */
  const watchingAgainRef = useRef(false);
  const [watchWait, setWatchWait] = useState<string | null>(null);
  const stopWatchWait = useCallback(() => setWatchWait(null), []);
  const watchedBeforeAskedRef = useRef<string | null>(null);

  const roomRef = useRef<RoomState | null>(null);
  const gameStateRef = useRef<WireGameState | null>(null);
  /** `matchState.over`, for the socket handlers. */
  const matchOverRef = useRef(false);
  const roundsPlayedRef = useRef(0);
  /** The last order applied for each table seen lately, so a table returned to keeps its own. */
  const stateOrderRef = useRef(new Map<string, StateOrder>());
  /** Tables this client left, by room id, with the code where it was known: `isLeft`. */
  const leftTablesRef = useRef(new Map<string, string | undefined>());
  /** The order of the last `game:turn_deadline` taken: a state at or below it carries an older clock. */
  const deadlineOrderRef = useRef<StateOrder | null>(null);
  const reconnectNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The server stamps every game:state with the viewer's seat index
  // (sanitizeStateForPlayer). -1 is an explicit "unknown" — never a real seat.
  const [mySeatIndex, setMySeatIndex] = useState(-1);
  const [turnDeadline, setTurnDeadline] = useState<TurnClock>(NO_TURN_DEADLINE);

  const socket = useSocketConnection();
  const { hide: hideInvite } = useInvites();
  const { link: ownLink, connected } = useOwnLink(socket);
  const [rejoinSpent, setRejoinSpent] = useState<RejoinSpent | null>(null);
  const onRejoinSpent = useCallback(
    (spent: RejoinSpent | null) => {
      setRejoinSpent(spent);
      if (spent && seatLossRef.current === "reclaiming") setLeftTable("vacated");
    },
    [setLeftTable]
  );
  const takeoverNoticeRef = useRef<NotificationData | null>(null);
  const rejoin = useRejoin(socket, userId, roomRef, gameStateRef, seatLossRef, onRejoinSpent, setWatchedBefore);

  const reclaimSeat = useCallback(() => {
    if (seatLossRef.current !== "vacated") return;
    setLeftTable("reclaiming");
    if (!rejoin.attempt()) setLeftTable("vacated");
  }, [rejoin, setLeftTable]);

  // Nothing else asks again while the socket stays up, so the way back stays on screen until used.
  useEffect(() => {
    if (!rejoinSpent) return;
    const notice: NotificationData = {
      type: "game_error",
      title: t("onlineGame.rejoinStalledTitle"),
      message: rejoinSpent.cause ? translateServerPayload(rejoinSpent.cause) : t("onlineGame.rejoinUnanswered"),
      sticky: true,
      // A spent reclaim left the seat `vacated`, which no rejoin asks for unless it is reclaimed.
      onPress: () => {
        if (seatLossRef.current === "vacated") reclaimSeat();
        else rejoin.attempt();
      },
    };
    showNotification(notice);
    return () => withdrawNotification(notice);
  }, [rejoinSpent, rejoin, reclaimSeat, showNotification, withdrawNotification]);

  const refuse = useCallback((payload: ServerPayload) => {
    const surface = gameStateRef.current ? "table" : roomRef.current ? "room" : "lobby";
    setError({ payload, seq: ++errorSeqRef.current, surface, openingCard: gameStateRef.current?.openingCard ?? null });
  }, []);

  /** The one teardown: whatever ends a table, nothing of it survives into the next. */
  const resetTable = useCallback(() => {
    rejoin.release();
    roomRef.current = null;
    const left = gameStateRef.current?.roomId;
    if (left !== undefined) stateOrderRef.current.delete(left);
    gameStateRef.current = null;
    matchOverRef.current = false;
    roundsPlayedRef.current = 0;
    setRoom(null);
    setGameState(null);
    setMySeatIndex(-1);
    setTurnDeadline(NO_TURN_DEADLINE);
    deadlineOrderRef.current = null;
    setIsSpectator(false);
    setSeatElsewhere(null);
    seatRequestRef.current = null;
    watchRef.current = null;
    watchAskRef.current = null;
    setWatchWait(null);
    setPlayerLeft(null);
    setToMenu(false);
    setRejoinFailed(false);
    setLeftTable(null);
    setError(null);
    setReconnectNotice(null);
    if (reconnectNoticeTimerRef.current) clearTimeout(reconnectNoticeTimerRef.current);
    setRematchVoteState(null);
    setEndMatchVoteState(null);
    setDisconnectedSeats({});
    setAutoPassed(0);
    trickRef.current = null;
    setTrickId(0);
    setMatchState(INITIAL_MATCH);
    setCumulativeScores({});
    setPlacementPoints({});
    setPlacementPointsCurrent(false);
    setRatingDeltas({});
    setRoundRecorded(false);
    setRatingsAfter({});
    setUnlocked([]);
  }, [rejoin, setLeftTable]);

  /** The table this client is at. Its room and its state come in either order. */
  const tableHere = useCallback(() => roomRef.current?.roomId ?? gameStateRef.current?.roomId, []);

  /**
   * What is still on its way from a table left is not that table coming back: `isLeft` until this
   * client asks for it again (`askAgainFor`). A table the server took away is not left.
   */
  const markLeft = useCallback((roomId: string | undefined, code?: string) => {
    if (roomId === undefined) return;
    leftTablesRef.current.set(roomId, code);
    forgetOldest(leftTablesRef.current);
  }, []);
  const isLeft = useCallback((roomId: string | undefined) => roomId !== undefined && leftTablesRef.current.has(roomId), []);
  /** An ask that names no code may be answered with any table, and a table left without its code with any ask. */
  const askAgainFor = useCallback((code: string | undefined) => {
    for (const [roomId, leftCode] of leftTablesRef.current) {
      if (code === undefined || leftCode === undefined || leftCode === code) leftTablesRef.current.delete(roomId);
    }
  }, []);

  const leaveTable = useCallback(() => {
    markLeft(tableHere(), roomRef.current?.code ?? (isWatched(gameStateRef.current) ? watchRef.current?.code : undefined));
    resetTable();
  }, [markLeft, resetTable, tableHere]);

  /** The server is showing `roomId`: whatever stood here for another table goes first. */
  const takeUp = useCallback(
    (roomId: string | undefined) => {
      const here = tableHere();
      if (here !== undefined && roomId !== undefined && here !== roomId) leaveTable();
    },
    [leaveTable, tableHere]
  );

  /**
   * Gives up on the rejoin: the player is told why, then the table goes, which
   * is what sends them back to the lobby. The reason is shown first — the server
   * distinguishes a vacated seat from a finished match from a deploy that
   * invalidated it, and the teardown alone reads as the table simply vanishing.
   */
  const abandonRejoin = useCallback(
    (payload: ServerPayload) => {
      // A seat the table gave up is the server accounting for itself, not a
      // refusal: same teardown, but nothing went wrong and it should not read
      // as though it did.
      const released = payload.code === "SEAT_RELEASED";
      showNotification({
        type: released ? "game_info" : "game_error",
        title: t(released ? "onlineGame.seatReleasedTitle" : "onlineGame.rejoinFailedTitle"),
        message: translateServerPayload(payload),
        duration: Reading.notice,
      });
      resetTable();
      setRejoinFailed(true);
    },
    [showNotification, resetTable]
  );

  /**
   * Every intent waits to be told it arrived and says so if it never was — a
   * move that vanished used to look exactly like a player who did not move.
   */
  const deliver = useCallback(
    <E extends IntentEvent>(event: E, ...args: SendArgs<E>) => {
      if (event.startsWith("room:")) rejoin.roomIntentSent();
      return send(socket, event, ...args).then((outcome) => {
        if (undelivered(outcome)) {
          notifyError(t(event.startsWith("game:") ? "game.moveNotDelivered" : "room.requestNotDelivered"), {
            duration: Reading.notice,
          });
        }
        return outcome;
      });
    },
    [socket, notifyError, rejoin]
  );

  const askToWatch = useCallback(
    (code: string): Promise<IntentOutcome> => {
      const ask = { code };
      if (!isWatched(gameStateRef.current) || watchRef.current?.code === code) watchRef.current = ask;
      watchAskRef.current = ask;
      return deliver("room:spectate", ask).then((outcome) => {
        // A late refusal of something else can have dropped it: `room:error` names no request.
        if (outcome.ok && !watchRef.current && isWatched(gameStateRef.current)) watchRef.current = ask;
        if (outcome.ok && watchRef.current === ask) watchAskRef.current = null;
        // Down, the next connect asks again, and that newer ask is then the one to judge.
        const failed = undelivered(outcome) || notAnAnswer(outcome.code);
        if (!failed || watchAskRef.current !== ask || !socket?.connected) return outcome;
        watchAskRef.current = null;
        if (watchRef.current === ask) {
          watchRef.current = null;
          if (isWatched(gameStateRef.current)) resetTable();
          else setIsSpectator(false);
        }
        // The table's own failure comes in the ack alone, and `deliver` has told only what never landed.
        if (watchingAgainRef.current) setRejoinFailed(true);
        else if (outcome.code && !undelivered(outcome)) refuse({ code: outcome.code, message: t("common.unknownError") });
        return outcome;
      });
    },
    [deliver, refuse, resetTable, socket]
  );

  useEffect(() => {
    if (watchWait === null) return;
    const timer = setInterval(() => {
      if (socket?.connected && !watchAskRef.current) void askToWatch(watchWait);
    }, WATCH_AGAIN_MS);
    return () => clearInterval(timer);
  }, [watchWait, askToWatch, socket]);

  useEffect(() => {
    if (watchedBefore === null || watchedBefore === watchedBeforeAskedRef.current) return;
    watchedBeforeAskedRef.current = watchedBefore;
    // A table asked for since is the one wanted.
    if (watchRef.current || seatRequestRef.current || tableHere() !== undefined) return;
    watchingAgainRef.current = true;
    watchRef.current = { code: watchedBefore };
    // Down, the next connect asks.
    if (socket?.connected) void askToWatch(watchedBefore);
  }, [watchedBefore, askToWatch, socket, tableHere]);

  useEffect(() => {
    const onConnect = () => {
      // Who came back meanwhile was told to a socket that was down; the rejoin re-sends who is still away.
      setDisconnectedSeats({});
      // The server forgets a watcher with their socket, and a watcher has no seat to rejoin.
      if (watchRef.current) return void askToWatch(watchRef.current.code);
      rejoin.attempt();
    };

    // Rendering is all the parse protects; the server decides every outcome.
    // The room is forgotten so a cold start does not rejoin into the same payload.
    const unreadable = (event: string, error: unknown) => {
      rejoin.hold({ roomId: null });
      reportError(new Error(`${event} does not match this bundle's protocol: ${String(error)}`));
      requireUpdate();
    };

    const onRoomState = (raw: unknown) => {
      const parsed = roomStateSchema.safeParse(raw);
      if (!parsed.success) return unreadable("room:state", parsed.error);
      learnFigures(parsed.data);
      const read = parsed.data as unknown as RoomState;
      if (isLeft(read.roomId)) return;
      takeUp(read.roomId);
      const before = roomRef.current;
      // Past its lobby a room can be sent without it, and what the deal said still stands.
      const data = read.rankedFor || before?.roomId !== read.roomId ? read : { ...read, rankedFor: before.rankedFor };
      roomRef.current = data;
      setRoom(data);
      rejoin.answered();
      rejoin.hold(handlesFor(data));
    };

    // Server payloads carry { code, params, message }; render the code in the
    // player's language and fall back to the server's own English text if
    // the code is not one we recognize.
    const onRoomError = (payload: ServerPayload) => {
      // A refused `room:rejoin` is the one room:error that answers a room the
      // player no longer holds: the lobby on screen is a roster the server has
      // already dropped them from, so it goes with the error rather than
      // leaving them waiting on a game they are not in.
      const reading = rejoin.roomError(payload.code);
      const watchAsk = watchAskRef.current;
      if (watchAsk && resendIntent(payload.code)) {
        // `send` is still asking; `askToWatch` judges how that ends.
        if (!gameStateRef.current && !watchingAgainRef.current) refuse(payload);
        return;
      }
      watchAskRef.current = null;
      if (watchAsk && watchingAgainRef.current) {
        watchingAgainRef.current = false;
        watchRef.current = null;
        rejoin.hold({ watchedCode: null });
        setRejoinFailed(true);
        return;
      }
      const waits = payload.code === "MATCH_NOT_STARTED" && watchAsk && !gameStateRef.current ? watchAsk.code : null;
      setWatchWait(waits);
      const watching = isWatched(gameStateRef.current);
      // A watcher's table goes the same way: refused again, nothing more of it will arrive. A refusal
      // of anything else asked from it leaves it standing.
      if (reading === "ends" || reading === "gone" || (watching && watchAsk && watchAsk === watchRef.current)) resetTable();
      else if (!watching) watchRef.current = null;
      // `spectateRoom` claims the flag before the server has answered, and a
      // refusal is the only answer some attempts ever get. Left set it would
      // send `room:unspectate` for the next table the player actually sits at,
      // which releases nothing — the seat stays occupied and keeps being dealt.
      setIsSpectator(isWatched(gameStateRef.current));
      if (waits === null && reading !== "told" && reading !== "gone") refuse(payload);
      if (payload.code === "SEATED_ELSEWHERE" && typeof payload.params?.roomId === "string") {
        setSeatElsewhere({ at: "elsewhere", roomId: payload.params.roomId });
      }
    };

    const onGameState = (
      raw: unknown,
      // Answering is the whole point: a broadcast nobody confirms is re-sent,
      // and the last state of a round has no later one to correct it.
      ack?: () => void
    ) => {
      ack?.();
      const parsed = gameStateSchema.safeParse(raw);
      if (!parsed.success) return unreadable("game:state", parsed.error);
      const state = parsed.data as unknown as WireGameState;
      if (isLeft(state.roomId)) return;
      const order = orderOf(state);
      const orders = stateOrderRef.current;
      if (order) {
        if (!supersedes(order, orders.get(order.roomId) ?? null)) return;
        orders.delete(order.roomId);
        orders.set(order.roomId, order);
        forgetOldest(orders);
      }
      const watched = isWatched(state);
      const asked = watchAskRef.current;
      // The table on screen says nothing of another one asked for.
      const watch = !watched ? null : tableHere() === state.roomId ? watchRef.current : asked ?? watchRef.current;
      takeUp(state.roomId);
      watchRef.current = watch;
      watchingAgainRef.current = false;
      // Still out until the server answers it: a state can come from before a drop.
      watchAskRef.current = watched ? asked : null;
      setIsSpectator(watched);
      setWatchWait(null);
      rejoin.answered();
      if (supersedes(order, deadlineOrderRef.current)) {
        setTurnDeadline({ turnDeadlineMs: state.turnDeadlineMs, turnRemainingMs: state.turnRemainingMs });
      }
      const seatLost = seatLossRef.current !== null;
      if (typeof state.viewerSeatIndex === "number") {
        setMySeatIndex(state.viewerSeatIndex);
        setLeftTable(null);
      }

      const prev = gameStateRef.current;
      const announced = exchangeAnnouncementOf(prev, state);
      if (announced) announce(announced);

      // A finished table re-sent (a reclaimed seat, say) comes without the
      // tally, which the server still holds.
      const sameResults = state.roundOver && prev?.roundOver === true;
      gameStateRef.current = state;
      setGameState(state);
      trickRef.current = trickSeen(trickRef.current, state, `${state.roomId}|${state.dealtAt}`);
      setTrickId(trickRef.current.id);
      if (!sameResults) setRematchVoteState(null);
      if (!state.roundOver) setPlacementPointsCurrent(false);
      // A connection lost at one result can come back at the next, with no live state between.
      if (prev?.roundOver && (!state.roundOver || state.dealtAt !== prev.dealtAt)) setUnlocked([]);

      // Held between rounds too: only `game:round_over` says the match ended, and it follows this
      // state, so results re-sent must not take back what it said.
      const seatedAt = watched ? undefined : tableHere();
      if (seatedAt !== undefined && seatLossRef.current === null && (!sameResults || seatLost)) {
        rejoin.hold({ roomId: seatedAt });
      }
      // A dealt table is not a lobby any more, and `room:start` broadcasts no
      // fresh room:state — this is the only thing that retires the handle.
      rejoin.hold({ waitingCode: null, watchedCode: watch?.code ?? null });
    };

    const onGameNotification = (
      payload: ServerPayload & { type: string }
    ) => {
      // The page a match without a result ends on says why itself.
      if (roundsPlayedRef.current === 0 && payload.code !== undefined && ENDS_UNCOUNTED.has(payload.code)) {
        if (takeoverNoticeRef.current) withdrawNotification(takeoverNoticeRef.current);
        return;
      }
      const text = translateServerPayload(payload);
      const dealt = gameStateRef.current;
      const me = dealt?.players[dealt.viewerSeatIndex ?? -1]?.name;
      if (payload.code === "PLAYER_AFK_AUTO_PASS") turnLagAutoPassed(String(payload.params?.username));
      // The server names the seat by the dealt `players[seat].name`, so that is what is compared; the
      // viewer's own pass is the table's float, not a banner.
      if (payload.code === "PLAYER_AFK_AUTO_PASS" && me !== undefined && payload.params?.username === me) {
        setAutoPassed((n) => n + 1);
      } else if (payload.type === "afk") {
        const username = String(payload.params?.username);
        const mine = me !== undefined && username === me;
        const move = dealt?.lastMove;
        // One code says that a seat's time ran out, whichever move was made for it; the state it follows says which.
        const played = payload.code === "PLAYER_AFK_AUTO_PASS" && move?.kind === "play" && dealt?.players[move.seat]?.name === username;
        showNotification({
          type: "afk",
          title: t(payload.code === "PLAYER_AFK_AUTO_EXCHANGE" ? "exchange.chipTitle" : played ? "game.autoPlayTitle" : "game.autoPassTitle"),
          message: played ? t("game.autoPlayed", { username }) : mine ? t("game.autoExchangedYou") : text,
          duration: Reading.notice,
        });
      } else {
        showNotification({
          type: "game_info",
          title: t("common.notice"),
          message: text,
          duration: Reading.notice,
        });
      }
    };

    const onMatchState = ({
      target,
      length,
      roundsPlayed,
      scores,
      rankedFor,
    }: {
      target: number;
      length: MatchLength;
      roundsPlayed?: number;
      scores: Record<string, number>;
      rankedFor?: string[];
    }) => {
      if (rankedFor && roomRef.current && rankedFor.join() !== roomRef.current.rankedFor?.join()) {
        roomRef.current = { ...roomRef.current, rankedFor };
        setRoom(roomRef.current);
      }
      matchOverRef.current = false;
      roundsPlayedRef.current = roundsPlayed ?? 0;
      setMatchState({ ...INITIAL_MATCH, target, length, roundsPlayed: roundsPlayed ?? 0 });
      setCumulativeScores(scores);
      // No round has been played on this match yet, so nothing has been
      // awarded — carrying the last match's deltas over would print them
      // beside a fresh scoreboard.
      setPlacementPoints({});
      setRatingDeltas({});
      setRatingsAfter({});
      setRoundRecorded(false);
    };

    const onRoundOver = (raw: unknown) => {
      const parsed = roundOverSchema.safeParse(raw);
      if (!parsed.success) return unreadable("game:round_over", parsed.error);
      const {
        finishingOrder,
        scores,
        matchTarget,
        matchLength,
        roundsPlayed,
        matchOver,
        matchWinnerIds,
        matchContinues,
        isDraw,
        ratingDeltas,
        ratingsAfter,
        recorded,
      } = parsed.data;
      if (matchOver) rejoin.hold({ roomId: null, watchedCode: null });
      matchOverRef.current = matchOver;
      roundsPlayedRef.current = roundsPlayed;
      // Kept whole and keyed by user id: this context has no identity of its
      // own, and the overlay that shows the number already knows whose it is.
      setRatingDeltas(ratingDeltas);
      setRatingsAfter(ratingsAfter);
      setRoundRecorded(recorded);
      setPlacementPointsCurrent(true);
      setCumulativeScores(Object.fromEntries(scores.map((r) => [r.engineId, r.total])));
      setPlacementPoints(Object.fromEntries(scores.map((r) => [r.engineId, r.points])));
      const dealt = gameStateRef.current;
      if (dealt && !dealt.roundOver) {
        gameStateRef.current = finishedTable(dealt, finishingOrder);
        setGameState(gameStateRef.current);
      }
      setMatchState({
        target: matchTarget,
        length: matchLength,
        roundsPlayed,
        over: matchOver,
        winners: matchWinnerIds,
        isDraw,
        continues: matchContinues,
      });
      // The stats queries are configured with `staleTime: Infinity`
      // (lib/query-client.ts), so without this the profile keeps showing
      // whatever it read on first open for the rest of the session — a player
      // finishes a match and their counters, history and achievements do not
      // move. A round just finished, so this is exactly when they are stale.
      markStale(qc, stale.afterRound);
    };

    const onVoteState = (vs: RematchVoteState) => setRematchVoteState(vs);
    // It comes with every state; an unchanged one keeps its object, so a move wakes no reader of it.
    const onEndMatchVoteState = (vs: RematchVoteState) =>
      setEndMatchVoteState((cur) => (cur && cur.total === vs.total && cur.votes.join() === vs.votes.join() ? cur : vs));

    const onReaction = (r: { emoji: string } & Speaker) => pushReaction(r);

    const onPhrase = ({ phrase, ...from }: { phrase: string } & Speaker) => {
      if (isPhrase(phrase)) pushReaction({ phrase, ...from });
    };

    const clearDisconnectedSeat = (seat: number | null | undefined) => {
      if (typeof seat !== "number") return;
      setDisconnectedSeats((cur) => {
        if (!(seat in cur)) return cur;
        const next = { ...cur };
        delete next[seat];
        return next;
      });
    };

    const onPlayerLeft = (payload: Parameters<ServerToClientEvents["game:player_left"]>[0]) => {
      setPlayerLeft(payload);
      clearDisconnectedSeat(payload.seatIndex);
    };

    // A vacated seat handed to a bot — the table survives, so this is a
    // notice and nothing more. It must stay separate from game:player_left,
    // which drives the blocking "Match interrupted" teardown and would eject
    // every remaining human from a game the server is still keeping alive.
    const onSeatBotTakeover = (
      payload: ServerPayload & { userId: string; username: string; seatIndex: number }
    ) => {
      if (payload.userId === userId) {
        setLeftTable("vacated");
        // A cold start must not take back a seat only the player's own press may (docs/product/GAME-RULES.md § Decisions).
        rejoin.hold({ roomId: null });
      } else {
        const notice: NotificationData = { type: "game_info", title: t("common.notice"), message: translateServerPayload(payload), duration: Reading.notice };
        takeoverNoticeRef.current = notice;
        showNotification(notice);
      }
      // The seat is vacated now, not merely disconnecting — the sanitized
      // state's own `vacated` flag carries the label from here on.
      clearDisconnectedSeat(payload.seatIndex);
    };

    const onAwaySummary = (summary: AwaySummary) => showNotification(awaySummaryNotice(summary));

    // A rejoin hears the same ones again, and an unlock is once for ever.
    const onUnlocked = ({ achievementIds }: { achievementIds: string[] }) =>
      setUnlocked((cur) => (achievementIds.every((id) => cur.includes(id)) ? cur : [...new Set([...cur, ...achievementIds])]));

    const onPlayerDisconnected = (
      payload: ServerPayload & { userId: string; seatIndex?: number | null }
    ) => {
      // Kept as the server's payload, not rebuilt as a sentence: its
      // `params.seconds` is the grace the server is configured with.
      const notice = { payload, back: false };
      setReconnectNotice(notice);
      if (reconnectNoticeTimerRef.current) clearTimeout(reconnectNoticeTimerRef.current);
      reconnectNoticeTimerRef.current = setTimeout(() => {
        setReconnectNotice((cur) => (cur === notice ? null : cur));
      }, 10_000);

      // The seat itself carries this for the whole grace, not a ten-second
      // banner — driven from the server's own `params.seconds`, never a
      // second client-side clock.
      const seconds = payload.params?.seconds;
      const seatIndex = payload.seatIndex;
      if (typeof seatIndex === "number" && typeof seconds === "number") {
        setDisconnectedSeats((cur) => ({
          ...cur,
          [seatIndex]: { seconds, resetKey: `${seatIndex}|${Date.now()}` },
        }));
      }
    };

    const onPlayerReconnected = (
      payload: ServerPayload & { userId: string; username: string; seatIndex?: number | null }
    ) => {
      const { seatIndex, username } = payload;
      const known = roomRef.current;
      // A roster sent while a bot held their seat is without them, and none is sent on their return.
      if (known && typeof seatIndex === "number" && !known.players.some((p) => p.userId === payload.userId)) {
        roomRef.current = { ...known, players: [...known.players, { seatIndex, userId: payload.userId, username }] };
        setRoom(roomRef.current);
      }
      clearDisconnectedSeat(seatIndex);
      // The room is told, the returner included; their own link already says it (`linkPill`).
      if (payload.userId === userId) return;
      const notice = { payload, back: true };
      setReconnectNotice(notice);
      if (reconnectNoticeTimerRef.current) clearTimeout(reconnectNoticeTimerRef.current);
      reconnectNoticeTimerRef.current = setTimeout(() => {
        setReconnectNotice((cur) => (cur === notice ? null : cur));
      }, 3_500);
    };

    const onRejoinFailed = (data: RejoinRefusal) => {
      if (rejoin.failed(data, () => abandonRejoin(data)) !== "ended") return;
      // A finished match has nothing left to come back to: its results stay until the player leaves them.
      if (matchOverRef.current && seatLossRef.current === null) return rejoin.answered();
      abandonRejoin(data);
    };

    // The room-wide announcement that the lobby is over. `game:state` is
    // addressed to one player and is the only other thing that says so, so a
    // player it does not reach has nothing else to act on: this is what turns
    // a missed deal into one extra round trip instead of a stranded screen.
    const onGameStarted = () => {
      if (gameStateRef.current) return;
      rejoin.attempt();
    };

    const onTurnDeadline = (raw: unknown) => {
      const parsed = turnDeadlineSchema.safeParse(raw);
      if (!parsed.success) {
        reportError(new Error(`game:turn_deadline does not match this bundle's protocol: ${String(parsed.error)}`));
        return;
      }
      const { roomId, epoch, seq, turnDeadlineMs, turnRemainingMs } = parsed.data;
      const order = { roomId, epoch, seq };
      const at = gameStateRef.current?.roomId;
      if ((at !== undefined && at !== roomId) || isLeft(roomId)) return;
      if (!reaches(order, stateOrderRef.current.get(roomId) ?? null) || !reaches(order, deadlineOrderRef.current)) return;
      deadlineOrderRef.current = order;
      setTurnDeadline({ turnDeadlineMs, turnRemainingMs });
    };

    // A replaced session asks nothing more on this socket; its notice would ask on a closed one.
    const onSocketError = (payload: ServerPayload) => {
      if (payload.code === SESSION_REPLACED) rejoin.answered();
    };

    const onFigures = (people: unknown) => learnFigures(people);

    socket?.on("socket:error", onSocketError);
    socket?.on("game:started", onGameStarted);
    socket?.on("connect", onConnect);
    socket?.on("room:state", onRoomState);
    socket?.on("game:figures", onFigures);
    socket?.on("room:error", onRoomError);
    socket?.on("game:state", onGameState);
    socket?.on("game:turn_deadline", onTurnDeadline);
    socket?.on("game:error", refuse);
    socket?.on("game:notification", onGameNotification);
    socket?.on("game:round_over", onRoundOver);
    socket?.on("game:match_state", onMatchState);
    socket?.on("game:vote_state", onVoteState);
    socket?.on("game:end_match_vote_state", onEndMatchVoteState);
    socket?.on("game:reaction", onReaction);
    socket?.on("game:phrase", onPhrase);
    socket?.on("game:player_left", onPlayerLeft);
    socket?.on("game:seat_bot_takeover", onSeatBotTakeover);
    socket?.on("game:away_summary", onAwaySummary);
    socket?.on("game:achievements_unlocked", onUnlocked);
    socket?.on("game:player_disconnected", onPlayerDisconnected);
    socket?.on("game:player_reconnected", onPlayerReconnected);
    socket?.on("game:rejoin_failed", onRejoinFailed);

    return () => {
      socket?.off("socket:error", onSocketError);
      socket?.off("game:started", onGameStarted);
      socket?.off("connect", onConnect);
      socket?.off("room:state", onRoomState);
      socket?.off("game:figures", onFigures);
      socket?.off("room:error", onRoomError);
      socket?.off("game:state", onGameState);
      socket?.off("game:turn_deadline", onTurnDeadline);
      socket?.off("game:error", refuse);
      socket?.off("game:notification", onGameNotification);
      socket?.off("game:round_over", onRoundOver);
      socket?.off("game:match_state", onMatchState);
      socket?.off("game:vote_state", onVoteState);
      socket?.off("game:end_match_vote_state", onEndMatchVoteState);
      socket?.off("game:reaction", onReaction);
      socket?.off("game:phrase", onPhrase);
      socket?.off("game:player_left", onPlayerLeft);
      socket?.off("game:seat_bot_takeover", onSeatBotTakeover);
      socket?.off("game:away_summary", onAwaySummary);
      socket?.off("game:achievements_unlocked", onUnlocked);
      socket?.off("game:player_disconnected", onPlayerDisconnected);
      socket?.off("game:player_reconnected", onPlayerReconnected);
      socket?.off("game:rejoin_failed", onRejoinFailed);
      // This timer owns a setState that would otherwise fire after unmount.
      if (reconnectNoticeTimerRef.current) clearTimeout(reconnectNoticeTimerRef.current);
      // The reaction store outlives this provider, so its contents and its
      // pending removals both have to go with the table.
      clearReactions();
    };
  }, [socket, userId, rejoin, resetTable, takeUp, tableHere, isLeft, abandonRejoin, showNotification, withdrawNotification, qc, announce, refuse, setLeftTable, askToWatch]);

  /** The seat this client would lose by going to another table. */
  const seatHere = useCallback((): SeatHeld | null => {
    if (matchOverRef.current || seatLossRef.current === "vacated" || isWatched(gameStateRef.current)) return null;
    if (gameStateRef.current) return { at: "match" };
    if (!roomRef.current) return null;
    return { at: roomRef.current.status === "waiting" ? "room" : "match" };
  }, []);

  /** Every way to another table goes through here: a seat held is asked about first, and null is that question. */
  const takeTable = useCallback(
    (
      send: () => Promise<IntentOutcome>,
      { from, code, watch = false }: { from?: EntrySource; code?: string; watch?: boolean }
    ): Promise<IntentOutcome | null> => {
      const request: TableRequest = {
        claims: !watch,
        ask: () => {
          if (from) setEntrySource(from);
          // A rejoin_failed latched by an earlier, unrelated room (e.g. a
          // force-quit from a waiting lobby) must not survive into a room the
          // player is deliberately starting fresh. The outstanding `game:rejoin` ref
          // is left alone on purpose — it is cleared only by a reply that matches it,
          // which is what makes the stale-reply guard a guard.
          setRejoinFailed(false);
          // The flag decides whether leaving releases a seat, so a table still on screen keeps its own.
          if (!gameStateRef.current) setIsSpectator(watch);
          // A new attempt retires the last one's refusal. The banner is dismissed by
          // hand and by nothing else, so a standing error otherwise outlives the
          // table it was about and hides this attempt's own answer behind it.
          setError(null);
          setWatchWait(null);
          rejoin.cancelLobby();
          askAgainFor(code);
          // What is watched stays watched until the answer; an earlier ask that never came to a table does not.
          if (!isWatched(gameStateRef.current)) watchRef.current = null;
          if (watchAskRef.current !== watchRef.current) watchAskRef.current = null;
          watchingAgainRef.current = false;
          seatRequestRef.current = request;
          return send();
        },
      };
      const seat = code !== undefined && code === roomRef.current?.code ? null : seatHere();
      if (!seat) return request.ask();
      seatRequestRef.current = request;
      setSeatElsewhere(seat);
      return Promise.resolve(null);
    },
    [rejoin, seatHere, askAgainFor]
  );

  const createRoom = useCallback((gameMode: "free_for_all" | "teams", maxPlayers: number) => {
    void takeTable(() => deliver("room:create", { gameMode, maxPlayers }, { retry: false }), { from: "friends" });
  }, [deliver, takeTable]);

  const joinRoom = useCallback((input: string) => {
    const code = joinCode(input);
    if (!code) return Promise.resolve(null);
    const join = () => {
      hideInvite(code);
      return deliver("room:join", { code }, { retry: false });
    };
    return takeTable(join, { from: "friends", code });
  }, [deliver, takeTable, hideInvite]);

  const spectateRoom = useCallback(
    (input: string) => {
      const code = joinCode(input);
      if (code) void takeTable(() => askToWatch(code), { code, watch: true });
    },
    [askToWatch, takeTable]
  );

  const leaveRoom = useCallback((to?: "menu") => {
    // A spectator never took a seat, so room:leave has nothing to release —
    // sending it anyway would run the seated teardown for a table this socket
    // does not occupy.
    if (isSpectator) deliver("room:unspectate");
    // Named, because a leave pressed while the connection is down arrives on a socket the server
    // has mapped to no table.
    else deliver("room:leave", { roomId: tableHere() });
    leaveTable();
    setToMenu(to === "menu");
  }, [deliver, isSpectator, leaveTable, tableHere]);

  const dismissSeatElsewhere = useCallback(() => setSeatElsewhere(null), []);

  const returnToSeat = useCallback(() => {
    if (seatElsewhere?.at !== "elsewhere") return;
    setSeatElsewhere(null);
    setError(null);
    leftTablesRef.current.delete(seatElsewhere.roomId);
    rejoin.hold({ roomId: seatElsewhere.roomId });
    rejoin.attempt();
  }, [seatElsewhere, rejoin]);

  const leaveSeatElsewhere = useCallback(() => {
    if (seatElsewhere === null) return;
    const request = seatRequestRef.current;
    if (seatElsewhere.at === "room" && request?.claims) {
      setSeatElsewhere(null);
      void request.ask();
      return;
    }
    const here = tableHere();
    const roomId = seatElsewhere.at === "elsewhere" ? seatElsewhere.roomId : here;
    if (roomId === here) leaveTable();
    else {
      markLeft(roomId);
      rejoin.hold({ roomId: null });
    }
    setSeatElsewhere(null);
    setError(null);
    seatRequestRef.current = request;
    void deliver("room:leave", { roomId }).then(({ ok }) => {
      // A request replaced or cancelled while the leave was out is no longer wanted.
      if (ok && request !== null && seatRequestRef.current === request) void request.ask();
    });
  }, [seatElsewhere, rejoin, leaveTable, markLeft, tableHere, deliver]);

  const quickmatch = useCallback((maxPlayers: number, gameMode: "free_for_all" | "teams") => {
    const offline = !socket?.connected;
    // socket.io holds an emit made offline and drops it when its ack times out, unless a connection came first;
    // an ack that timed out on a live connection may answer a request the server already seated.
    return takeTable(() => deliver("room:quickmatch", { maxPlayers, gameMode }, { retry: false }), { from: "quickmatch" }).then(
      (outcome) => outcome !== null && !(undelivered(outcome) && offline && !socket?.connected)
    );
  }, [deliver, takeTable, socket]);

  const setRoomVisibility = useCallback((visibility: "public" | "private") => {
    deliver("room:setVisibility", { visibility });
  }, [deliver]);

  const startGame = useCallback((opts?: {
    fillWithBots?: boolean;
    botPersonality?: BotPersonalityId;
    matchLength?: MatchLength;
  }) => {
    deliver("room:start", opts);
  }, [deliver]);

  const voteRematch = useCallback((wants = true) => {
    deliver("game:rematch_vote", { wants });
  }, [deliver]);

  const voteToEndMatch = useCallback((wants: boolean) => {
    deliver("game:end_match_vote", { wants });
  }, [deliver]);

  // A move refused as out of turn was made against a state this client may have missed the
  // successor of; nothing else would bring that successor until the next broadcast.
  const catchUpIfStale = useCallback(
    (outcome: IntentOutcome) => {
      if (outcome.code === "NOT_YOUR_TURN") rejoin.attempt();
    },
    [rejoin]
  );

  const playCards = useCallback((cardIds: string[]) => {
    const state = gameStateRef.current;
    if (state) void deliver("game:play", { cardIds, turn: state.turn }).then(catchUpIfStale);
  }, [deliver, catchUpIfStale]);

  const pass = useCallback(async (expected?: LastMove) => {
    const state = gameStateRef.current;
    if (!state || (expected && moveSince(expected, state.lastMove))) return false;
    const outcome = await deliver("game:pass", { turn: state.turn });
    catchUpIfStale(outcome);
    return outcome.ok;
  }, [deliver, catchUpIfStale]);

  const giveExchangeCard = useCallback((cardId: string) => {
    const state = gameStateRef.current;
    if (state) void deliver("game:exchange_give_card", { cardId, turn: state.turn }).then(catchUpIfStale);
  }, [deliver, catchUpIfStale]);

  const sendPhrase = useCallback((phrase: Phrase) => {
    deliver("game:phrase", { phrase });
  }, [deliver]);

  const sendReaction = useCallback((emoji: Reaction) => {
    deliver("game:reaction", { emoji });
  }, [deliver]);

  const clearError = useCallback(
    (seq: number) => setError((cur) => (cur?.seq === seq ? null : cur)),
    []
  );
  const clearPlayerLeft = useCallback(() => setPlayerLeft(null), []);
  const clearRejoinFailed = useCallback(() => setRejoinFailed(false), []);
  const retryConnection = useCallback(() => {
    if (socket) reconnectSocket(socket);
  }, [socket]);

  // One memo per slice, each over only its own state. Two slices sharing a
  // memo, or a dep list reaching past its own slice, is a split that passes
  // every shape check and saves nothing — which is why what pins these is a
  // render count (tests/native/sliceRenderCounts.test.tsx).
  const pill = linkPill(ownLink, connected, !!reconnectNotice?.back);
  const connectionValue = useMemo(
    () => ({
      connected,
      error,
      reconnectNotice,
      playerLeft,
      rejoinFailed,
      clearError,
      clearPlayerLeft,
      clearRejoinFailed,
      retryConnection,
      ownLink,
      pill,
    }),
    [connected, error, reconnectNotice, playerLeft, rejoinFailed, clearError, clearPlayerLeft, clearRejoinFailed, retryConnection, ownLink, pill]
  );

  const hasGame = gameState !== null;
  const roomValue = useMemo(
    () => ({
      room,
      entrySource,
      isSpectator,
      hasGame,
      createRoom,
      joinRoom,
      spectateRoom,
      watchWaits: watchWait !== null,
      stopWatchWait,
      leaveRoom,
      toMenu,
      seatElsewhere,
      returnToSeat,
      leaveSeatElsewhere,
      dismissSeatElsewhere,
      quickmatch,
      setRoomVisibility,
      startGame,
    }),
    [room, entrySource, isSpectator, hasGame, createRoom, joinRoom, spectateRoom, watchWait, stopWatchWait, leaveRoom, toMenu, seatElsewhere, returnToSeat, leaveSeatElsewhere, dismissSeatElsewhere, quickmatch, setRoomVisibility, startGame]
  );

  const tableValue = useMemo(
    () => ({ gameState, mySeatIndex, playCards, pass, sendReaction, sendPhrase, disconnectedSeats, autoPassed, trickId, leftTable, reclaimSeat }),
    [gameState, mySeatIndex, playCards, pass, sendReaction, sendPhrase, disconnectedSeats, autoPassed, trickId, leftTable, reclaimSeat]
  );

  const turnClockValue = useMemo(
    () => ({
      turnRemainingMs: turnDeadline.turnRemainingMs,
      turnDeadlineMs: turnDeadline.turnDeadlineMs,
    }),
    [turnDeadline]
  );

  const matchValue = useMemo(
    () => ({
      matchState,
      cumulativeScores,
      placementPoints,
      placementPointsCurrent,
      ratingDeltas,
      roundRecorded,
      ratingsAfter,
      unlocked,
      rematchVoteState,
      endMatchVoteState,
      voteRematch,
      voteToEndMatch,
    }),
    [matchState, cumulativeScores, placementPoints, placementPointsCurrent, ratingDeltas, roundRecorded, ratingsAfter, unlocked, rematchVoteState, endMatchVoteState, voteRematch, voteToEndMatch]
  );

  const exchangeValue = useMemo(
    () => ({ exchangeAnnouncing, exchangeAnnounceData, giveExchangeCard, acknowledgeExchange }),
    [exchangeAnnouncing, exchangeAnnounceData, giveExchangeCard, acknowledgeExchange]
  );

  return (
    <ConnectionContext.Provider value={connectionValue}>
      <RoomContext.Provider value={roomValue}>
        <TableContext.Provider value={tableValue}>
          <TurnClockContext.Provider value={turnClockValue}>
            <MatchContext.Provider value={matchValue}>
              <ExchangeContext.Provider value={exchangeValue}>
                {children}
              </ExchangeContext.Provider>
            </MatchContext.Provider>
          </TurnClockContext.Provider>
        </TableContext.Provider>
      </RoomContext.Provider>
    </ConnectionContext.Provider>
  );
}
