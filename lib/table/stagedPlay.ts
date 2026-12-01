// What the cards a player has picked up amount to, and whether GIOCA will take
// them.
//
// Relative and extensioned, not `@/`: these are runtime imports — docs/agents/checks.md,
// "Node's TypeScript loader".
import {
  checkSelection,
  getAllValidPlays,
  type Card,
  type Combination,
  type SelectionRefusal,
  type TableDemand,
} from "../game/gameEngine.ts";

/** Why GIOCA is dim: the engine's code, or "play" when the selection is not what is wrong. */
export type PlayButtonLabel = "play" | SelectionRefusal;

export interface StagedPlay {
  /** The selection as cards, in hand order. */
  cards: Card[];
  /** The rules accept them *and* it is this player's turn. What GIOCA is lit by. */
  playable: boolean;
  /** Why not, when it is not. Two words for the button, a key for the sentence. */
  refusal: PlayButtonLabel;
  /** What the tap would play, when it would play. */
  combo: Combination | null;
}

/** GIOCA off the viewer's turn, before a tap that would refuse, and before one that would play. */
export type GiocaFace = "dim" | "soft" | "ready";

/**
 * Ready when the tap will act: a playable staging, the bare lead (playing is the only move there), or the
 * exchange's give once a card is picked. Soft is still pressed, and answered with the refusal.
 */
export function giocaFace(i: { lit: boolean; staged: StagedPlay; leading: boolean; giving: { picked: boolean } | null }): GiocaFace {
  if (!i.lit) return "dim";
  const ready = i.giving ? i.giving.picked : i.staged.playable || (i.leading && i.staged.cards.length === 0);
  return ready ? "ready" : "soft";
}

export type TableFacts = {
  hand: Card[];
  demand: TableDemand;
  isMyTurn: boolean;
  isFinished: boolean;
};

/** Some selection of this hand is legal right now — so PASSA is a choice, not the only move. */
export function canBeatPileOf(input: TableFacts): boolean {
  if (!input.isMyTurn || input.isFinished) return false;
  return getAllValidPlays(input.hand, input.demand).length > 0;
}

export function readStagedPlay(input: TableFacts & { selectedIds: string[] }): StagedPlay {
  const cards = input.hand.filter((c) => input.selectedIds.includes(c.id));
  const check = checkSelection(cards, input.demand);
  const myMove = input.isMyTurn && !input.isFinished;
  return {
    cards,
    playable: check.ok && myMove,
    refusal: !myMove || input.selectedIds.length === 0 || check.ok ? "play" : check.code,
    combo: check.ok && myMove ? check.combo : null,
  };
}
