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

/** Which of the keys and the hand are on the table: a key that can do nothing fades out rather than standing dimmed. */
export function keysShown(i: { roundOver: boolean; isFinished: boolean; exchangeOpen: boolean; isNewTrick: boolean; matchOnTable: boolean }): { passa: boolean; gioca: boolean; hand: boolean } {
  const playing = !i.roundOver && !i.isFinished;
  return { passa: playing && PASS_KEY[turnAction({ exchangeOpen: i.exchangeOpen, leading: i.isNewTrick })] !== "idle", gioca: playing, hand: !i.matchOnTable };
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

export const CHIP_KEYS: Record<TurnState, TranslationKey> = {
  matchOver: "gameShared.matchOver",
  roundOver: "gameShared.roundOver",
  dealing: "gameShared.dealing",
  yourTurn: "gameShared.yourTurn",
  turnOf: "gameShared.turnOf",
};

const SPOKEN_KEYS: Record<TurnState, TranslationKey> = {
  matchOver: "gameTable.a11yMatchOver",
  roundOver: "gameTable.a11yRoundOver",
  dealing: "gameTable.a11yDealing",
  yourTurn: "gameTable.a11yYourTurn",
  turnOf: "gameTable.a11yTurnOf",
};

export interface TurnClock {
  active: boolean;
  /** Whether the count is drawn: the viewer's seat is on move, or a vote is counting. */
  revealed: boolean;
  /** Whether its last seconds sound the alarm: the viewer still owes the move, or the vote. */
  warns: boolean;
}

export interface TurnPresentation {
  chip: { text: string; spoken: string; lit: boolean };
  clock: TurnClock;
  /** Whether PASSA and GIOCA count down the viewer's own deadline in its urgent window. */
  keyClock: boolean;
  /** Whether the seat on the clock draws its ring. */
  seatClock: boolean;
  /** The seat whose ring sweeps: the one the table shows on move, or the exchange winner while the exchange is open. */
  clockSeat: number | null;
  /** The one window the chip and the ring both read. */
  window: { seconds: number; resetKey: string; running: boolean; held: boolean; onExpire?: () => void };
}

/** Whether PASSA and GIOCA draw their clock, `msLeft` before a `seconds` deadline: in its urgent window only. */
export function keyClockShows(msLeft: number, seconds: number): boolean {
  return msLeft <= urgentThresholdSeconds(seconds) * 1000;
}

/** Whether the turn chip draws its seconds: a revealed count, unless PASSA and GIOCA are drawing it already. */
export function chipDrawsSeconds(turn: { revealed: boolean; keyClock: boolean }, secondsLeft: number, seconds: number): boolean {
  return turn.revealed && !(turn.keyClock && keyClockShows(secondsLeft * 1000, seconds));
}

/** The turn chip, its countdown and the seat ring's, from one reading of the turn. */
export function turnPresentation(i: {
  roundOver: boolean;
  /** Read only with `roundOver`. */
  matchOver: boolean;
  dealing: boolean;
  /** The seat the table shows on move is the viewer's; `isMyTurn` is the true turn. */
  shownTurnIsMine: boolean;
  onMoveName: string;
  /** `chip` outranks the state. */
  exchange: { chip: string | null; choiceOpen: boolean; viewerIsWinner: boolean; open: boolean; winnerSeat: number | null };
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
  const state = turnState({ roundOver, matchOver: i.matchOver, dealing: i.dealing, viewerOnMove: clockShown && !i.dealing });
  const say = (key: TranslationKey) => (state === "turnOf" ? i.t(key, { name: i.onMoveName }) : i.t(key));
  const announcementHolds = i.holdingForStart && timer?.table === "offline";
  // The ring only ever sits on a seat whose turn it is, and never on one that has gone out:
  // `getNextActivePlayer` (lib/game/gameEngine.ts) steps over an empty hand.
  const giveHeld = !!timer && exchange.open && !TURN_POLICY[timer.table].give.timed;
  const runs = (who: { isMyTurn: boolean; isFinished: boolean }) =>
    !!timer &&
    turnTimerActive({ ...who, roundOver, exchangeHolds: giveHeld, announcementHolds });
  const turnResetKey = `${i.turnToken}|${timer?.resetKey ?? ""}`;
  const action = turnAction({ exchangeOpen: exchange.open, leading: i.isNewTrick });
  const timedHere = !!timer && underDeadline(timer.table, action, false);
  const active = timedHere && runs({ isMyTurn: i.isMyTurn, isFinished: i.isFinished });
  // The seat runs whenever the chip does and on more: offline, a lead runs the window though the
  // chip has no deadline there, so only an active chip's turn expires.
  const onClock = exchange.open ? exchange.winnerSeat : i.shownTurnSeat;
  const seatClock = !!timer && (onClock === null || !i.isBot(onClock)) && runs({ isMyTurn: true, isFinished: false });
  return {
    chip: {
      text: exchange.chip ?? say(CHIP_KEYS[state]),
      spoken: exchange.chip ?? say(SPOKEN_KEYS[state]),
      lit: exchange.chip === null ? state === "yourTurn" : exchange.choiceOpen && exchange.viewerIsWinner,
    },
    clock: vote ? { active: true, revealed: true, warns: !vote.voted } : { active, revealed: clockShown, warns: true },
    keyClock: !vote && active && clockShown,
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
