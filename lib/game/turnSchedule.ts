import { actingSeat, isBombOrRoyal, openingIsPending, TURN_TIMEOUT_MS, type GameState } from "./gameEngine.ts";
import { isOneWay } from "./sharedGameFlow.ts";

export type TableKind = "online" | "offline";

/** What the table shows before the seat on move may act, in the order it shows them. */
export const GATES = ["landing", "show", "handoff", "deal", "receive", "ceremony", "oneWay", "opening"] as const;
export type Gate = (typeof GATES)[number];

export type TurnAction = "give" | "lead" | "follow";

export interface TurnPolicy {
  /** A human on move here is under a deadline. */
  timed: boolean;
  /** A bot on move here thinks once the gates are past. */
  thinks: boolean;
}

/** docs/product/GAME-RULES.md § Decisions, "The turn clock". */
export const TURN_POLICY: Readonly<Record<TableKind, Readonly<Record<TurnAction, TurnPolicy>>>> = {
  online: {
    give: { timed: true, thinks: true },
    lead: { timed: true, thinks: true },
    follow: { timed: true, thinks: true },
  },
  offline: {
    give: { timed: false, thinks: true },
    lead: { timed: false, thinks: true },
    follow: { timed: true, thinks: true },
  },
};

/** Whether a seat on move is under a deadline: a bot never is, a human is where the table's policy says. */
export function underDeadline(table: TableKind, action: TurnAction, bot: boolean): boolean {
  return !bot && TURN_POLICY[table][action].timed;
}

export const BOT_THINK_MS = 1200;

/** A bot's think while the round is `playingOut`, by what it follows; `moment` is a hand emptied. */
export const PLAYING_OUT_THINK_MS = { play: 100, pass: 100, trickClosed: 450, moment: 500 } as const;

/** docs/product/GAME-RULES.md § Decisions, "The turn clock": the offline player's own choice of how long the turns `TURN_POLICY` times there run. */
export const OFFLINE_CLOCKS = ["standard", "relaxed", "off"] as const;
export type OfflineClock = (typeof OFFLINE_CLOCKS)[number];

const OFFLINE_TURN_MS: Readonly<Record<OfflineClock, number | null>> = {
  standard: TURN_TIMEOUT_MS,
  relaxed: 2 * TURN_TIMEOUT_MS,
  off: null,
};

export function isOfflineClock(v: unknown): v is OfflineClock {
  return OFFLINE_CLOCKS.some((clock) => clock === v);
}

/** How long an offline human's timed turn runs; null when the player has turned the clock off, and no offline turn is timed. */
export function offlineTurnSeconds(clock: OfflineClock): number | null {
  const ms = OFFLINE_TURN_MS[clock];
  return ms === null ? null : ms / 1000;
}

/** docs/product/GAME-RULES.md § Decisions, "The turn clock": whether the table's open menu, or the app left for another, holds the seat on move. */
const MENU_HOLDS: Readonly<Record<TableKind, boolean>> = { online: false, offline: true };

/** How long an offline round's result stays up untouched once it is open; `roundResultDealMs` (lib/timeline/roundEnding.ts) times it from the landing. */
export const ROUND_RESULT_HOLD_MS = 6000;

export interface TurnSlot {
  seat: number;
  bot: boolean;
  action: TurnAction;
  gates: readonly Gate[];
  timed: boolean;
  thinkMs: number;
  /** While the table's menu is open or the app is out of sight the seat waits: its deadline and a bot's think stand still, and resume where they were. */
  menuHolds: boolean;
}

/** What a bot's think has left once the menu releases it, `spentMs` of it run before: it resumes, it does not start over. */
export function thinkLeft(thinkMs: number, spentMs: number): number {
  return Math.max(0, thinkMs - spentMs);
}

const NO_GATES: readonly Gate[] = [];

/** Whether several humans play this offline table on one device, which is then handed from seat to seat. */
export const deviceIsShared = (state: GameState, isBot: (seat: number) => boolean): boolean =>
  state.players.filter((_, seat) => !isBot(seat)).length > 1;

/** docs/product/GAME-RULES.md § Decisions, "The turn clock": no human at this offline table holds a card any more, so its bots play the round out at their quicker pace. */
export function playingOut(state: GameState, table: TableKind, isBot: (seat: number) => boolean): boolean {
  const humans = state.players.filter((_, seat) => !isBot(seat));
  return table === "offline" && humans.length > 0 && humans.every((p) => p.hand.length === 0);
}

type Moved = Pick<GameState, "players" | "lastMove" | "lastPlayedCombination">;

function playingOutThinkMs({ lastMove, players }: Moved): number {
  if (lastMove.kind === "pass") return PLAYING_OUT_THINK_MS[lastMove.closedTrick ? "trickClosed" : "pass"];
  const emptied = "seat" in lastMove && players[lastMove.seat]?.hand.length === 0;
  return PLAYING_OUT_THINK_MS[emptied ? "moment" : "play"];
}

/** A bomb or a royal straight costs the bot after it one more `BOT_THINK_MS` at either pace: the table's word on it clears within that (tests/engine/turnSchedule.test.ts). */
function botThinkMs(state: Moved, quick: boolean): number {
  const { lastMove, lastPlayedCombination } = state;
  const named = lastMove.kind === "play" && lastPlayedCombination !== null && isBombOrRoyal(lastPlayedCombination);
  return (quick ? playingOutThinkMs(state) : BOT_THINK_MS) + (named ? BOT_THINK_MS : 0);
}

/** How long a turn met by the viewer's standing pass is left on the table before it passes: a bot's beat, so the table keeps its pace. */
export const standingPassMs = (state: Moved): number => botThinkMs(state, false);

function humanGates(state: GameState, table: TableKind, isBot: (seat: number) => boolean): readonly Gate[] {
  const opening: readonly Gate[] = openingIsPending(state) ? ["opening"] : NO_GATES;
  if (table === "online" || !deviceIsShared(state, isBot)) return opening;
  const { kind } = state.lastMove;
  return [...(kind === "play" || kind === "pass" ? (["show"] as const) : NO_GATES), "handoff", ...opening];
}

function tableGates(state: GameState, quick: boolean): readonly Gate[] {
  switch (state.lastMove.kind) {
    case "play":
      return quick ? ["landing"] : NO_GATES;
    case "deal":
      if (state.exchangePhase?.kind === "open") return ["deal", "receive"];
      if (state.exchangePhase?.kind === "twoJokers") return ["deal", "ceremony"];
      if (isOneWay(state.exchangePhase)) return ["deal", "oneWay"];
      return ["deal"];
    case "giveback":
      return ["ceremony"];
    default:
      return NO_GATES;
  }
}

/** Which row of `TURN_POLICY` a turn is: the exchange's give outranks a lead, a lead is a turn with nothing to answer. */
export function turnAction(facts: { exchangeOpen: boolean; leading: boolean }): TurnAction {
  return facts.exchangeOpen ? "give" : facts.leading ? "lead" : "follow";
}

/**
 * Who acts next, after which gates, and whether against a deadline; null once the round is over.
 * A human's gates are the opening notice, which its own client holds out of the server's sight, and,
 * where several humans share one device, the last move shown to its end and that device reaching the seat; every other gate runs inside
 * the human's own window. `offlineClock` is the offline
 * player's setting, which an offline caller must name.
 */
export function turnSchedule(state: GameState, table: "online", isBot: (seat: number) => boolean): TurnSlot | null;
export function turnSchedule(state: GameState, table: "offline", isBot: (seat: number) => boolean, offlineClock: OfflineClock): TurnSlot | null;
export function turnSchedule(state: GameState, table: TableKind, isBot: (seat: number) => boolean, offlineClock?: OfflineClock): TurnSlot | null {
  if (state.roundOver) return null;
  const seat = actingSeat(state);
  const bot = isBot(seat);
  const action = turnAction({ exchangeOpen: state.exchangePhase?.kind === "open", leading: state.lastPlayedCombination === null });
  const policy = TURN_POLICY[table][action];
  const quick = playingOut(state, table, isBot);
  return {
    seat,
    bot,
    action,
    gates: bot ? tableGates(state, quick) : humanGates(state, table, isBot),
    timed: underDeadline(table, action, bot) && (table === "online" || (offlineClock !== undefined && offlineTurnSeconds(offlineClock) !== null)),
    thinkMs: bot && policy.thinks ? botThinkMs(state, quick) : 0,
    menuHolds: MENU_HOLDS[table],
  };
}
