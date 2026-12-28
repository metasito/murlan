// Whether passing is open, and when the turn clock is running.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { TFn, TranslationKey } from "@/lib/i18n";
import { TURN_POLICY, turnAction, underDeadline, type TableKind, type TurnAction } from "../lib/game/turnSchedule.ts";

// ─── Pass affordance ─────────────────────────────────────────────────────────

export interface TurnFacts {
  isMyTurn: boolean;
  isFinished: boolean;
  isNewTrick: boolean;
  exchangeOpen: boolean;
}

/** What a press of PASSA meets: the pass; the refusal, since leading a trick is compulsory; or nothing, off the viewer's turn or in the give. */
export type PassKey = "pass" | "lead" | "idle";
const PASS_KEY: Record<TurnAction, PassKey> = { give: "idle", lead: "lead", follow: "pass" };
export function passKeyOf(facts: TurnFacts): PassKey {
  if (!facts.isMyTurn || facts.isFinished) return "idle";
  return PASS_KEY[turnAction({ exchangeOpen: facts.exchangeOpen, leading: facts.isNewTrick })];
}

/** Which of the keys and the hand answer: the keys only while the viewer is `asked` for a play or a card to give. `keysStand` keeps their place, dimmed, for as long as the viewer is in the round. */
export function keysShown(i: { asked: boolean; roundOver: boolean; isFinished: boolean; exchangeOpen: boolean; isNewTrick: boolean; matchOnTable: boolean }): { passa: boolean; gioca: boolean; hand: boolean; keysStand: boolean } {
  const keysStand = !i.roundOver && !i.isFinished;
  const playing = i.asked && keysStand;
  return { passa: playing && PASS_KEY[turnAction({ exchangeOpen: i.exchangeOpen, leading: i.isNewTrick })] !== "idle", gioca: playing, hand: !i.matchOnTable, keysStand };
}

/** Seconds left at which the clock-running-out sound starts. */
export const CLOCK_RUNNING_OUT_SECONDS = 5;
/** …and the share of the clock it spends visibly urgent. */
const URGENT_FRACTION = 0.4;

/**
 * When the countdown turns red, given how long it runs for. Proportional
 * rather than fixed because a five-second warning on a short clock arrives
 * too late to act on. The clock-running-out sound keeps its own fixed, later
 * threshold — a warning you can see for twelve seconds is fine, one you can
 * hear for twelve seconds is nagging.
 */
export function urgentThresholdSeconds(clockSeconds: number): number {
  return Math.max(CLOCK_RUNNING_OUT_SECONDS, Math.ceil(clockSeconds * URGENT_FRACTION));
}

/** Whether the turn countdown should run on this client; which turns are under a deadline at all is `TURN_POLICY`'s. */
export function turnTimerActive(opts: {
  isMyTurn: boolean;
  isFinished: boolean;
  roundOver: boolean;
  /** The exchange is open and its give has no deadline at this table: `TURN_POLICY.give.timed` is false. */
  exchangeHolds: boolean;
  /**
   * An announcement is holding the table, and this client owns the deadline it
   * would be holding. A pause a server is not keeping would draw a clock with
   * more time on it than the seat actually has, so the caller passes false
   * online however long the announcement is up.
   */
  announcementHolds?: boolean;
}): boolean {
  if (!opts.isMyTurn || opts.isFinished) return false;
  if (opts.roundOver || opts.exchangeHolds) return false;
  if (opts.announcementHolds) return false;
  return true;
}

/** The urgent ring's 1Hz dim-and-back: a repeating beat, not a one-shot transition, so not a Motion step. */
export const RING_PULSE_MS = 1000;

/** How many beats the ring has left to pulse; 0 means none. */
export function pulseRepeats(urgentMs: number, leftMs: number): number {
  return Math.ceil(Math.min(urgentMs, leftMs) / RING_PULSE_MS);
}

// ─── The turn, presented ─────────────────────────────────────────────────────

export interface TurnTimerConfig {
  /** Length of the countdown, in seconds; online a fraction, to the server's millisecond. */
  seconds: number;
  /**
   * Restarts the countdown when it changes, on top of the turn itself. Online
   * the server re-arms its window on paths that change no state — a rejoin,
   * a disconnect — and the clock has to follow.
   */
  resetKey?: string;
  /** Whose deadline this is: `TURN_POLICY` says which turns the chip counts down on (seat rings always run). */
  table: TableKind;
  /**
   * Called when the countdown reaches zero. Offline this auto-passes locally;
   * online it is omitted, because the server owns the timeout and the client
   * countdown is only a display of it.
   */
  onExpire?: () => void;
  /** The table that keeps this clock is holding it: it stands still and resumes with what was left (`TurnSlot.menuHolds`). */
  held?: boolean;
}

export type TurnState = "matchOver" | "roundOver" | "dealing" | "yourTurn" | "turnOf";

export function turnState(i: { roundOver: boolean; matchOver: boolean; dealing: boolean; viewerOnMove: boolean }): TurnState {
  if (i.roundOver) return i.matchOver ? "matchOver" : "roundOver";
  if (i.dealing) return "dealing";
  return i.viewerOnMove ? "yourTurn" : "turnOf";
}

const SPOKEN_KEYS: Record<TurnState, TranslationKey> = {
  matchOver: "gameTable.a11yMatchOver",
  roundOver: "gameTable.a11yRoundOver",
  dealing: "gameTable.a11yDealing",
  yourTurn: "gameTable.a11yYourTurn",
  turnOf: "gameTable.a11yTurnOf",
};

export interface TurnClock {
  active: boolean;
  /** Whether the viewer is told of the count: their own seat is on move, or a vote is counting. */
  revealed: boolean;
  /** Whether its last seconds sound the alarm: the viewer still owes the move, or the vote. */
  warns: boolean;
}

export interface TurnPresentation {
  /** What a reader hears of every turn; the seats, the light and the keys show it. */
  chip: { spoken: string };
  clock: TurnClock;
  /** Whether the seat on the clock draws its ring. */
  seatClock: boolean;
  /** The seat whose ring sweeps: the one the table shows on move, or the exchange winner while the exchange is open. */
  clockSeat: number | null;
  /** The one window the chip and the ring both read. */
  window: { seconds: number; resetKey: string; running: boolean; held: boolean; onExpire?: () => void };
}

type ClockFacts = Pick<Parameters<typeof turnPresentation>[0], "roundOver" | "exchange" | "timer" | "holdingForStart" | "isNewTrick" | "isMyTurn" | "isFinished">;

/** Who the window runs for, and whether the viewer's own turn is under a deadline: of the true turn, whatever the table shows. */
function turnRuns(i: ClockFacts) {
  const { exchange, timer, roundOver } = i;
  const announcementHolds = i.holdingForStart && timer?.table === "offline";
  const giveHeld = !!timer && exchange.open && !TURN_POLICY[timer.table].give.timed;
  const runs = (who: { isMyTurn: boolean; isFinished: boolean }) =>
    !!timer &&
    turnTimerActive({ ...who, roundOver, exchangeHolds: giveHeld, announcementHolds });
  const action = turnAction({ exchangeOpen: exchange.open, leading: i.isNewTrick });
  const timedHere = !!timer && underDeadline(timer.table, action, false);
  return { active: timedHere && runs({ isMyTurn: i.isMyTurn, isFinished: i.isFinished }), seats: runs({ isMyTurn: true, isFinished: false }) };
}

/** `TurnPresentation.clock.active`, for who does not follow the shown turn. */
export function clockIsActive(i: ClockFacts & { vote?: object | null }): boolean {
  return !!i.vote || turnRuns(i).active;
}

/** The table's sentence, the viewer's clock and the seat ring's, from one reading of the turn. */
export function turnPresentation(i: {
  roundOver: boolean;
  /** Read only with `roundOver`. */
  matchOver: boolean;
  dealing: boolean;
  /** The seat the table shows on move is the viewer's; `isMyTurn` is the true turn. */
  shownTurnIsMine: boolean;
  onMoveName: string;
  /** `chip` outranks the state. */
  exchange: { spoken: string | null; open: boolean; winnerSeat: number | null };
  timer?: TurnTimerConfig;
  /** The seat the table lights as on move, null while an exchange or the round's outcome holds the turn. */
  shownTurnSeat: number | null;
  /** The server arms no deadline for a bot or a vacated seat, so neither draws a ring. */
  isBot: (seat: number) => boolean;
  /** The next-round vote's deadline, which takes the chip's countdown while no turn runs. */
  vote?: { seconds: number; resetKey: string; voted: boolean } | null;
  isMyTurn: boolean;
  isFinished: boolean;
  isNewTrick: boolean;
  holdingForStart: boolean;
  held: boolean;
  turnToken: string;
  t: TFn;
}): TurnPresentation {
  const { exchange, timer, vote, roundOver } = i;
  const clockShown = i.shownTurnIsMine && !i.isFinished && !roundOver;
  const state = turnState({ roundOver, matchOver: i.matchOver, dealing: i.dealing, viewerOnMove: i.shownTurnIsMine });
  const say = (key: TranslationKey) => (state === "turnOf" ? i.t(key, { name: i.onMoveName }) : i.t(key));
  // The ring only ever sits on a seat whose turn it is, and never on one that has gone out:
  // `getNextActivePlayer` (lib/game/gameEngine.ts) steps over an empty hand.
  const { active, seats } = turnRuns(i);
  const turnResetKey = `${i.turnToken}|${timer?.resetKey ?? ""}`;
  // The seat runs whenever the chip does and on more: offline, a lead runs the window though the
  // chip has no deadline there, so only an active chip's turn expires.
  const onClock = exchange.open ? exchange.winnerSeat : i.shownTurnSeat;
  const seatClock = !!timer && (onClock === null || !i.isBot(onClock)) && seats;
  return {
    chip: {
      spoken: exchange.spoken ?? say(SPOKEN_KEYS[state]),
    },
    clock: vote ? { active: true, revealed: true, warns: !vote.voted } : { active, revealed: clockShown, warns: true },
    seatClock,
    clockSeat: seatClock ? onClock : null,
    window: vote
      ? { seconds: vote.seconds, resetKey: `vote|${vote.resetKey}`, running: true, held: false }
      : {
          seconds: timer?.seconds ?? 0,
          resetKey: turnResetKey,
          running: seatClock,
          held: i.held || timer?.held === true,
          onExpire: active ? timer?.onExpire : undefined,
        },
  };
}
