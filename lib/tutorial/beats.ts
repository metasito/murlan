import {
  type Card,
  type Suit,
  type Rank,
  type CombinationType,
  type GameState,
  type ExchangePhase,
  type TableDemand,
  buildCombination,
  getCardDisplayRank,
  getRankStrength,
  getSuitSymbol,
  getValidGivebackCards,
  actingSeat,
  applyMove,
  emptyRankTally,
} from "../game/gameEngine.ts";
import type { TFn, TranslationKey } from "../i18n.ts";
import { readStagedPlay, type PlayButtonLabel, type StagedPlay } from "../table/stagedPlay.ts";
import { playRefusalLabel } from "../table/playRefusal.ts";

/** The tutorial's own sentence for a refusal the staged play reports; one with none gets the game's. */
export const TUTORIAL_REFUSAL_KEYS: Partial<Record<PlayButtonLabel, TranslationKey>> = {
  notACombination: "tutorial.errNotAValidCombo",
  royalUnbeatable: "tutorial.errRoyalBeatsAll",
  bombOnly: "tutorial.errOnlyHigherBomb",
  wrongType: "tutorial.errSameType",
  wrongLength: "tutorial.errSameLength",
  tooLow: "tutorial.errTooWeak",
};

// A card is known by its id from step to step, so no id recurs within a round.
function mk(rank: Exclude<Rank, "joker_bw" | "joker_colored">, suit: Suit): Card {
  return { id: `${rank}_${suit}`, suit, rank, isJoker: false };
}
const JOKER_COLORED: Card = { id: "joker_colored", suit: null, rank: "joker_colored", isJoker: true };

const TYPE_LABEL_KEYS: Record<CombinationType, TranslationKey> = {
  single: "tutorial.typeSingle",
  pair: "tutorial.typePair",
  triple: "tutorial.typeTriple",
  straight: "tutorial.typeStraight",
  bomb: "tutorial.typeBomb",
  royal_straight: "tutorial.typeRoyalStraight",
};

export interface PlayBeat {
  kind: "play";
  id: string;
  title: string;
  instruction: string;
  /** What is left of the round's hand when the step comes. */
  handCards: Card[];
  demand: TableDemand;
  expectedType: CombinationType;
  /** The cards the step spends, all of them: the steps after it need the rest. None where the answer is to pass. */
  spends: readonly string[];
  opponentLabel?: string;
  /** Said once it is played, where that is more than that it was right. */
  success?: string;
  /** The turn's own clock runs round the key. */
  timed?: boolean;
  passes?: boolean;
}

export type OpenExchangeState = GameState & { exchangePhase: Extract<ExchangePhase, { kind: "open" }> };

export interface ExchangeBeat {
  kind: "exchange";
  id: string;
  title: string;
  instruction: string;
  state: OpenExchangeState;
  success: string;
}

export type Beat = PlayBeat | ExchangeBeat;

const threeSpades = mk("3", "spades");

/** One step of the round: what Dea has put down, what the player spends on it, or that they pass. */
interface Trick {
  id: "open" | "respond" | "pass" | "pair" | "triple" | "straight" | "royal";
  dea?: Card[];
  type: CombinationType;
  spends: Card[];
  timed?: boolean;
}

/** The round from its first card to the player's last. */
const ROUND: readonly Trick[] = [
  { id: "open", type: "single", spends: [threeSpades] },
  { id: "respond", dea: [mk("6", "spades")], type: "single", spends: [mk("10", "clubs")], timed: true },
  { id: "pass", dea: [mk("2", "spades")], type: "single", spends: [], timed: true },
  { id: "pair", dea: [mk("8", "spades"), mk("8", "clubs")], type: "pair", spends: [mk("Q", "diamonds"), mk("Q", "spades")] },
  { id: "triple", type: "triple", spends: [mk("J", "clubs"), mk("J", "diamonds"), mk("J", "hearts")] },
  { id: "straight", type: "straight", spends: [mk("5", "clubs"), mk("6", "diamonds"), mk("7", "clubs"), mk("8", "diamonds"), mk("9", "spades")] },
  {
    id: "royal",
    dea: [mk("A", "spades"), mk("A", "hearts"), mk("A", "diamonds"), mk("A", "clubs")],
    type: "royal_straight",
    spends: [mk("4", "hearts"), mk("5", "hearts"), mk("6", "hearts"), mk("7", "hearts"), mk("8", "hearts"), mk("9", "hearts")],
  },
];

const inOrder = (cards: readonly Card[]) => [...cards].sort((a, b) => getRankStrength(a.rank) - getRankStrength(b.rank));

/** What the player holds as the next round is dealt, Dea's best card with it. */
const NEXT_HAND = inOrder([
  mk("3", "hearts"), mk("4", "diamonds"), mk("5", "diamonds"), mk("6", "clubs"), mk("6", "hearts"), mk("7", "clubs"), mk("8", "hearts"),
  mk("8", "diamonds"), mk("9", "spades"), mk("10", "clubs"), mk("10", "hearts"), mk("J", "spades"), mk("Q", "diamonds"), mk("Q", "clubs"),
  mk("K", "clubs"), mk("A", "hearts"), mk("A", "diamonds"), mk("2", "clubs"), JOKER_COLORED,
]);

// Rebuilt per render: the player's name is translated, and the locale is not known at import.
function buildExchangeState(t: TFn): OpenExchangeState {
  return {
    players: [
      { id: "player_0", name: t("tutorial.you"), hand: NEXT_HAND, type: "human" },
      { id: "player_1", name: "Dea", hand: [mk("4", "spades"), mk("7", "spades")], type: "bot" },
    ],
    currentTurnIndex: 0,
    lastPlayedCombination: null,
    lastPlayedBy: 0,
    passCount: 0,
    gameMode: "free_for_all",
    roundOver: false,
    finishingOrder: [],
    openingCard: null,
    playedRanks: emptyRankTally(),
    lastMove: { seq: 0, kind: "deal" },
    exchangePhase: { kind: "open", winnerIdx: 0, loserIdx: 1, cardFromLoser: JOKER_COLORED },
  };
}

/** The lesson: one round played to its last card, and the card given back after it. */
export function buildBeats(t: TFn): Beat[] {
  const plays = ROUND.map(({ id, dea, type, spends, timed }, i): PlayBeat => ({
    kind: "play",
    id,
    title: t(`tutorial.beat.${id}.title`),
    instruction: t(`tutorial.beat.${id}.instruction`),
    handCards: inOrder(ROUND.slice(i).flatMap((trick) => trick.spends)),
    demand: { toBeat: dea ? buildCombination(dea) : null, mustInclude: i === 0 ? threeSpades : null },
    expectedType: type,
    spends: spends.map((card) => card.id),
    opponentLabel: DEA_SAYS[id] && t(DEA_SAYS[id]),
    success: id === "royal" ? t("tutorial.beat.royal.success") : undefined,
    timed,
    passes: spends.length === 0,
  }));
  return [
    ...plays,
    {
      kind: "exchange",
      id: "exchange",
      title: t("tutorial.beat.exchange.title"),
      instruction: t("tutorial.beat.exchange.instruction"),
      state: buildExchangeState(t),
      success: t("tutorial.beat.exchange.success"),
    },
  ];
}

const DEA_SAYS: Partial<Record<Trick["id"], TranslationKey>> = {
  respond: "tutorial.beat.respond.opponentLabel",
  pass: "tutorial.beat.pass.opponentLabel",
  pair: "tutorial.beat.pair.opponentLabel",
  royal: "tutorial.beat.royal.opponentLabel",
};

function stageBeat(beat: PlayBeat, selectedIds: ReadonlySet<string>): StagedPlay {
  return readStagedPlay({
    hand: beat.handCards,
    selectedIds: [...selectedIds],
    demand: beat.demand,
    isMyTurn: true,
    isFinished: false,
  });
}

function refusalMessage(staged: StagedPlay, demand: TableDemand, t: TFn): string {
  const required = demand.mustInclude;
  if (staged.refusal === "needsStartCard" && required) {
    return t("tutorial.errMustIncludeCard", {
      rank: getCardDisplayRank(required.rank),
      suit: getSuitSymbol(required.suit),
    });
  }
  const key = TUTORIAL_REFUSAL_KEYS[staged.refusal];
  return key
    ? t(key)
    : playRefusalLabel(
        { refusal: staged.refusal, isMyTurn: true, isFinished: false, openingCard: null },
        t
      );
}

/** `allowed`: the table would take the play, and only the lesson asks for another. */
export function evaluatePlay(selectedIds: ReadonlySet<string>, beat: PlayBeat, t: TFn): { ok: boolean; allowed?: true; message: string } {
  if (selectedIds.size === 0) {
    return { ok: false, message: t("tutorial.errSelectAtLeastOne") };
  }

  const staged = stageBeat(beat, selectedIds);
  if (!staged.playable) {
    return { ok: false, message: refusalMessage(staged, beat.demand, t) };
  }

  const combo = buildCombination(staged.cards)!;
  if (combo.type !== beat.expectedType && !beat.passes) {
    return { ok: false, allowed: true, message: t("tutorial.errWrongExpectedType", { type: t(TYPE_LABEL_KEYS[beat.expectedType]) }) };
  }
  if (staged.cards.some(({ id }) => !beat.spends.includes(id))) return { ok: false, allowed: true, message: t("tutorial.errKeepForLater") };
  if (selectedIds.size < beat.spends.length) return { ok: false, allowed: true, message: t("tutorial.errPlayThemAll") };
  return { ok: true, message: beat.success ?? t("tutorial.right") };
}

export function exchangeHand(beat: ExchangeBeat): { hand: Card[]; receivedId: string } {
  const { winnerIdx, cardFromLoser } = beat.state.exchangePhase;
  return { hand: beat.state.players[winnerIdx].hand, receivedId: cardFromLoser.id };
}

export function evaluateExchange(selectedIds: ReadonlySet<string>, beat: ExchangeBeat, t: TFn): { ok: boolean; message: string } {
  const { hand, receivedId } = exchangeHand(beat);
  const selected = hand.find((c) => selectedIds.has(c.id));
  if (!selected) return { ok: false, message: t("tutorial.errSelectCardToReturn") };
  if (!getValidGivebackCards(hand, receivedId).some((c) => c.id === selected.id)) {
    return { ok: false, message: t(selected.id === receivedId ? "tutorial.errJustReceived" : "tutorial.errExchangeRange") };
  }
  if (applyMove(beat.state, actingSeat(beat.state), { kind: "giveback", cardId: selected.id }).ok) {
    return { ok: true, message: beat.success };
  }
  return { ok: false, message: t("tutorial.errExchangeGeneric") };
}
