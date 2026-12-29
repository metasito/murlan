// A card outside the process that holds it is its id alone, which names its rank and suit: the
// stored row (shared/persistedEnvelope.ts) and `game:state` (shared/protocol.ts) both carry these.
import { createDeck, type Card, type GameState } from "../lib/game/gameEngine.ts";

/** `T` with every card in it as its id. */
export type Packed<T> = T extends Card
  ? string
  : T extends (infer U)[]
    ? Packed<U>[]
    : T extends object
      ? { [K in keyof T]: Packed<T[K]> }
      : T;

type PackableState = Omit<GameState, "exchangePhase"> & {
  exchangePhase?: { kind: string; cardFromLoser?: Card; cardToLoser?: Card };
};

const DECK = new Map(createDeck().map((card) => [card.id, card]));

/** The deck's one object for the card, shared by every caller. */
export const cardOf = (id: string): Card | undefined => DECK.get(id);

export const packCard = (card: Card): string => card.id;

export function packCards<S extends PackableState>(state: S): Packed<S> {
  const { players, lastPlayedCombination: combo, openingCard, startReason: reason, exchangePhase: phase } = state;
  return {
    ...state,
    players: players.map((player) => ({ ...player, hand: player.hand.map(packCard) })),
    lastPlayedCombination: combo && { ...combo, cards: combo.cards.map(packCard) },
    openingCard: openingCard && packCard(openingCard),
    ...(reason?.card && { startReason: { ...reason, card: packCard(reason.card) } }),
    ...(phase && {
      exchangePhase: {
        ...phase,
        ...(phase.cardFromLoser && { cardFromLoser: packCard(phase.cardFromLoser) }),
        ...(phase.cardToLoser && { cardToLoser: packCard(phase.cardToLoser) }),
      },
    }),
  } as unknown as Packed<S>;
}
