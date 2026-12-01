import { actingSeat, openingIsPending, type GameState } from "./gameEngine.ts";
import { isOneWay } from "./sharedGameFlow.ts";

export type TableKind = "online" | "offline";

/** What the table shows before the seat on move may act, in the order it shows them. */
export const GATES = ["deal", "receive", "ceremony", "oneWay", "opening"] as const;
export type Gate = (typeof GATES)[number];

export type TurnAction = "give" | "lead" | "follow";

export interface TurnPolicy {
  /** A human on move here is under a deadline. */
  timed: boolean;
  /** A bot on move here waits `BOT_THINK_MS` once the gates are past. */
  thinks: boolean;
}

/** docs/GAME-RULES.md § Decisions, "The turn clock". */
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

/** docs/GAME-RULES.md § Decisions, "The turn clock": whether the table's open menu holds the seat on move. */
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
  /** While the table's menu is open the seat waits: its deadline and a bot's think stand still, and resume where they were. */
  menuHolds: boolean;
}

/** What a bot's think has left once the menu releases it, `spentMs` of it run before: it resumes, it does not start over. */
export function thinkLeft(thinkMs: number, spentMs: number): number {
  return Math.max(0, thinkMs - spentMs);
}

const NO_GATES: readonly Gate[] = [];

function tableGates(state: GameState): readonly Gate[] {
  switch (state.lastMove.kind) {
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
 * A human's gates are only the opening notice: its own client holds it there, out of the server's
 * sight, while every other gate runs inside the human's own window.
 */
export function turnSchedule(state: GameState, table: TableKind, isBot: (seat: number) => boolean): TurnSlot | null {
  if (state.roundOver) return null;
  const seat = actingSeat(state);
  const bot = isBot(seat);
  const action = turnAction({ exchangeOpen: state.exchangePhase?.kind === "open", leading: state.lastPlayedCombination === null });
  const policy = TURN_POLICY[table][action];
  return {
    seat,
    bot,
    action,
    gates: bot ? tableGates(state) : openingIsPending(state) ? ["opening"] : NO_GATES,
    timed: underDeadline(table, action, bot),
    thinkMs: bot && policy.thinks ? BOT_THINK_MS : 0,
    menuHolds: MENU_HOLDS[table],
  };
}
