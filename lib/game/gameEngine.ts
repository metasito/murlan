import type { BotPersonalityId } from "./botPersonalities.ts";

export const SUITS = ["hearts", "diamonds", "clubs", "spades"] as const;
export type Suit = (typeof SUITS)[number];

/** Weakest first: a rank's index here is its `getRankStrength`. */
export const RANK_ORDER = [
  "3", "4", "5", "6", "7", "8", "9", "10",
  "J", "Q", "K", "A", "2", "joker_bw", "joker_colored",
] as const;
export type Rank = (typeof RANK_ORDER)[number];

export interface Card {
  id: string;
  suit: Suit | null;
  rank: Rank;
  isJoker: boolean;
}

export const COMBINATION_TYPES = ["single", "pair", "triple", "straight", "bomb", "royal_straight"] as const;
export type CombinationType = (typeof COMBINATION_TYPES)[number];

export interface Combination {
  type: CombinationType;
  cards: Card[];
  strength: number;
}

export type GameMode = "free_for_all" | "teams";
export type PlayerType = "human" | "bot";
export type BotDifficulty = "easy" | "medium" | "hard";

export interface Player {
  id: string;
  name: string;
  hand: Card[];
  type: PlayerType;
  /** bot seats only. Absent means the default personality (lib/game/botPersonalities.ts). */
  personality?: BotPersonalityId;
  team?: "A" | "B";
  finishPosition?: number;
}

/**
 * Where a round's exchange stands (docs/GAME-RULES.md §10). The engine never writes `settledAt`:
 * the server stamps it when the phase closes, how long `cardToLoser` stays public, and a clock
 * inside the rules would make every engine test a different game.
 */
export type ExchangePhase =
  | { kind: "twoJokers"; winnerIdx: number; loserIdx: number }
  | { kind: "open"; winnerIdx: number; loserIdx: number; cardFromLoser: Card }
  | { kind: "settled"; winnerIdx: number; loserIdx: number; cardFromLoser: Card; cardToLoser?: Card; settledAt?: number };

export interface StartReason {
  type: "start_card" | "lost_round" | "won_no_exchange";
  card?: Card;
  playerIdx: number;
}

/** Card-free: `sanitizeStateForPlayer` sends it to every viewer as it is. */
export type LastMove =
  | { seq: 0; kind: "deal" }
  | { seq: number; kind: "play"; seat: number }
  | { seq: number; kind: "pass"; seat: number; closedTrick: boolean }
  | { seq: number; kind: "giveback"; seat: number };

export interface GameState {
  players: Player[];
  currentTurnIndex: number;
  lastPlayedCombination: Combination | null;
  /**
   * Who made the play on the table. `processPass` clears the combination when a
   * trick closes but leaves this naming that trick's winner, so it answers "who
   * holds the trick" only while `lastPlayedCombination` is set.
   */
  lastPlayedBy: number;
  passCount: number;
  gameMode: GameMode;
  roundOver: boolean;
  finishingOrder: string[];
  /** The card the round's opening play must contain, held by the seat on move; null once it is down. */
  openingCard: Card | null;
  startReason?: StartReason;
  exchangePhase?: ExchangePhase;
  /**
   * How many cards of each rank have been played this round, indexed by
   * `getRankStrength`. Public information — every seat watched them land — so
   * `sanitizeStateForPlayer` passes it through untouched.
   */
  playedRanks: number[];
  /**
   * `seq` counts the round's moves from the deal's 0. Play writes it through `startRound` and
   * `applyMove` alone; `replayStateAt` and `lib/captureStates.ts` write it for states nobody played.
   */
  lastMove: LastMove;
  /** When the server dealt the round; the engine never writes it, as it never writes `settledAt`. */
  dealtAt?: number;
}

export const RANK_SLOTS = RANK_ORDER.length;

export function getRankStrength(rank: Rank): number {
  return RANK_ORDER.indexOf(rank);
}

/** How many of each rank a full deck holds, indexed by `getRankStrength`. */
export const DECK_BY_STRENGTH: readonly number[] = RANK_ORDER.map((rank) =>
  rank === "joker_bw" || rank === "joker_colored" ? 1 : 4
);

export const emptyRankTally = (): number[] => new Array<number>(RANK_SLOTS).fill(0);

export function cardStrength(card: Card): number {
  return getRankStrength(card.rank);
}

function getStraightFaceValue(rank: Rank, aceAsHigh: boolean): number | null {
  if (rank === "joker_bw" || rank === "joker_colored") return null;
  if (rank === "A") return aceAsHigh ? 14 : 1;
  const map: Partial<Record<Rank, number>> = {
    "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7,
    "8": 8, "9": 9, "10": 10, "J": 11, "Q": 12, "K": 13,
  };
  return map[rank] ?? null;
}

// A straight is 5..13 cards. The rules impose no maximum beyond the 13
// distinct straight positions available (the Ace picks one end, never both).
const STRAIGHT_MIN_LEN = 5;
const STRAIGHT_MAX_LEN = 13;

// Jokers are never part of a straight, so there is no joker substitution here:
// the face values must be exactly `totalLen` strictly consecutive integers.
function isConsecutiveRanks(faceValues: number[], totalLen: number): boolean {
  if (faceValues.length !== totalLen) return false;
  const sorted = [...faceValues].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] !== sorted[i - 1] + 1) return false;
  }
  return true;
}

function isStraight(cards: Card[]): boolean {
  if (cards.length < STRAIGHT_MIN_LEN) return false;
  if (cards.length > STRAIGHT_MAX_LEN) return false;
  if (cards.some((c) => c.isJoker)) return false;

  for (const aceAsHigh of [false, true]) {
    const faceValues = cards
      .map((c) => getStraightFaceValue(c.rank, aceAsHigh))
      .filter((v): v is number => v !== null);
    if (isConsecutiveRanks(faceValues, cards.length)) return true;
  }
  return false;
}

/**
 * A straight's cards lowest face first, with the face each stands for: the one reading of the Ace that strength and the
 * order the table shows both take. A 13-card straight reads A-2-…-K, the Ace low (docs/GAME-RULES.md § 6); a shorter one
 * puts the Ace high when it can. Null when the cards are no straight.
 */
function readStraight(cards: Card[]): { card: Card; face: number }[] | null {
  if (cards.some((c) => c.isJoker)) return null;
  for (const aceAsHigh of cards.length === STRAIGHT_MAX_LEN ? [false, true] : [true, false]) {
    const ranked = cards.map((card) => ({ card, face: getStraightFaceValue(card.rank, aceAsHigh) ?? 0 }));
    if (isConsecutiveRanks(ranked.map((r) => r.face), cards.length)) return ranked.sort((a, b) => a.face - b.face);
  }
  return null;
}

function getStraightStrength(cards: Card[]): number {
  return readStraight(cards)?.at(-1)?.face ?? 0;
}

function straightFaceOrder(cards: Card[]): Card[] {
  return readStraight(cards)?.map((r) => r.card) ?? cards;
}

function isBomb(cards: Card[]): boolean {
  if (cards.length !== 4) return false;
  if (cards.some((c) => c.isJoker)) return false;
  const rank = cards[0].rank;
  return cards.every((c) => c.rank === rank);
}

function isRoyalStraight(cards: Card[]): boolean {
  if (cards.length < STRAIGHT_MIN_LEN) return false;
  if (cards.some((c) => c.isJoker)) return false;
  const suit = cards[0].suit;
  if (!suit) return false;
  return cards.every((c) => c.suit === suit) && isStraight(cards);
}

export function createDeck(): Card[] {
  const ranks: Rank[] = [
    "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A",
  ];
  const cards: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of ranks) {
      cards.push({ id: `${rank}_${suit}`, suit, rank, isJoker: false });
    }
  }
  cards.push({ id: "joker_bw", suit: null, rank: "joker_bw", isJoker: true });
  cards.push({ id: "joker_colored", suit: null, rank: "joker_colored", isJoker: true });
  return cards;
}

// This module is imported by the React Native client as well as by the server,
// so it must not `import` node:crypto at module scope — Metro would try to
// bundle it. `globalThis.crypto.getRandomValues` exists in Node 18+ and in
// React Native / Hermes; Math.random is only ever the last-resort fallback.
export type RandomSource = { getRandomValues(array: Uint32Array): Uint32Array };

const cryptoRandom: RandomSource = {
  getRandomValues(array) {
    const c = (globalThis as { crypto?: Partial<RandomSource> }).crypto;
    if (c && typeof c.getRandomValues === "function") return c.getRandomValues(array);
    for (let i = 0; i < array.length; i++) array[i] = Math.floor(Math.random() * 0x100000000);
    return array;
  },
};

/**
 * Unbiased random integer in [0, maxExclusive).
 * Rejection sampling over a uint32: a plain `% maxExclusive` is biased whenever
 * maxExclusive does not divide 2^32 evenly.
 */
function randomBelow(maxExclusive: number, source: RandomSource): number {
  if (maxExclusive <= 1) return 0;
  const range = 0x100000000;
  const limit = range - (range % maxExclusive); // largest unbiased multiple
  const buf = new Uint32Array(1);
  let value: number;
  do {
    source.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return value % maxExclusive;
}

function shuffleDeck(deck: Card[], random: RandomSource = cryptoRandom): Card[] {
  const shuffled = [...deck];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1, random);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

const HEADS_UP_HAND = 14;

/** The most cards `dealCards` gives any seat at this seat count. */
export function dealtHandSize(playerCount: number): number {
  return playerCount === 2 ? HEADS_UP_HAND : Math.ceil(createDeck().length / playerCount);
}

/**
 * Deals cards one at a time, round-robin from `firstSeat`. 4 players =
 * 14/14/13/13, 3 players = 18 each — the whole deck, so the 3♠ and both
 * Jokers are always in play. The two extra cards at 4 players land on
 * `firstSeat` and the seat after it, so rotating it between rounds is what
 * stops the same seats holding the bigger hand for the whole match
 * (docs/GAME-RULES.md §3, the dealer's rotation).
 *
 * 2 players is the one seat count that does NOT deal the whole deck: dealing
 * everything leaves each player able to deduce the other's exact hand by
 * elimination, so 14 cards go to each (28 of 54) and the remaining 26 are
 * left face down and unused for the round. It is the four-player hand size,
 * which is what makes a duel play like the game rather than like a
 * bomb-heavy variant of it (docs/GAME-RULES.md §3, decided in `docs/GAME-RULES.md` § Decisions).
 */
export function dealCards(
  playerCount: number,
  firstSeat = 0,
  random: RandomSource = cryptoRandom
): { hands: Card[][]; excluded: Card[] } {
  if (playerCount < 1) return { hands: [], excluded: [] };
  const deck = shuffleDeck(createDeck(), random);
  const hands: Card[][] = Array.from({ length: playerCount }, () => []);
  const start = ((firstSeat % playerCount) + playerCount) % playerCount;

  const handSize = dealtHandSize(playerCount);
  const dealt = Math.min(deck.length, handSize * playerCount);
  for (let i = 0; i < dealt; i++) {
    hands[(start + i) % playerCount].push(deck[i]);
  }
  return { hands, excluded: deck.slice(dealt) };
}

export function sortHand(hand: Card[]): Card[] {
  return [...hand].sort((a, b) => {
    const diff = cardStrength(a) - cardStrength(b);
    if (diff !== 0) return diff;
    const suitOrder: (Suit | null)[] = ["clubs", "diamonds", "hearts", "spades", null];
    return suitOrder.indexOf(a.suit) - suitOrder.indexOf(b.suit);
  });
}

/**
 * The holder of the 3♠ opens the first round and must include it in the play.
 * At 3 and 4 players the whole deck is dealt, so the 3♠ is always in
 * somebody's hand. At 2 players it can land in the undealt pile (§ dealCards)
 * — the "lowest card held by anyone" fallback below is what actually opens
 * those rounds, not just a defensive backstop.
 *
 * The synthesised-3♠ fallback below it exists only so a fully empty deal can
 * never crash.
 */
const OPENING_SUIT_ORDER: Card["suit"][] = ["clubs", "diamonds", "hearts", "spades"];

/** The card that opens a match whenever it is dealt. */
export const START_CARD: Card = { id: "3_spades", suit: "spades", rank: "3", isJoker: false };

function findStartingPlayer(
  players: Player[]
): { playerIdx: number; openingCard: Card } {
  for (let i = 0; i < players.length; i++) {
    const card = players[i].hand.find(
      (c) => c.rank === START_CARD.rank && c.suit === START_CARD.suit
    );
    if (card) return { playerIdx: i, openingCard: card };
  }

  // Defensive fallback: lowest card held by any player.
  let bestIdx = -1;
  let bestCard: Card | undefined;
  for (let i = 0; i < players.length; i++) {
    for (const card of players[i].hand) {
      if (
        !bestCard ||
        cardStrength(card) < cardStrength(bestCard) ||
        (cardStrength(card) === cardStrength(bestCard) &&
          OPENING_SUIT_ORDER.indexOf(card.suit) < OPENING_SUIT_ORDER.indexOf(bestCard.suit))
      ) {
        bestCard = card;
        bestIdx = i;
      }
    }
  }
  if (bestCard) return { playerIdx: bestIdx, openingCard: bestCard };

  // Unreachable unless every hand is empty.
  return {
    playerIdx: 0,
    openingCard: START_CARD,
  };
}

function getCombinationType(cards: Card[]): CombinationType | null {
  if (cards.length === 0) return null;

  if (isBomb(cards)) return "bomb";

  // Jokers can ONLY be played as single cards — never in multi-card combos
  if (cards.length === 1) return "single";

  if (cards.some((c) => c.isJoker)) return null;

  const nonJokers = cards;

  if (cards.length === 2) {
    if (nonJokers[0].rank === nonJokers[1].rank) return "pair";
    return null;
  }

  if (cards.length === 3) {
    const nonJokerRanks = new Set(nonJokers.map((c) => c.rank));
    if (nonJokerRanks.size === 1) return "triple";
    return null;
  }

  if (cards.length === 4) {
    return null;
  }

  if (isRoyalStraight(cards)) return "royal_straight";
  if (isStraight(cards)) return "straight";
  return null;
}

function getCombinationStrength(combination: Combination): number {
  const cards = combination.cards;
  switch (combination.type) {
    case "single":
      return cardStrength(cards[0]);
    // Pairs, triples and bombs are same-rank by construction and can never
    // contain a joker (jokers are singles only), so any card gives the rank.
    case "pair":
    case "triple":
      return cardStrength(cards[0]);
    case "straight":
    case "royal_straight":
      return getStraightStrength(cards);
    case "bomb":
      return cardStrength(cards[0]);
  }
}

export function buildCombination(cards: Card[]): Combination | null {
  const type = getCombinationType(cards);
  if (!type) return null;
  const ordered = type === "straight" || type === "royal_straight" ? straightFaceOrder(cards) : cards;
  const combo: Combination = { type, cards: ordered, strength: 0 };
  combo.strength = getCombinationStrength(combo);
  return combo;
}

/** Why the table refuses a combination: what it fails to beat. */
export type BeatRefusal = "royalUnbeatable" | "bombOnly" | "wrongType" | "wrongLength" | "tooLow";

/** Why a play is refused, in the order `checkPlay` asks. */
export type PlayRefusal =
  | "exchangeOpen"
  | "notHeld"
  | "notACombination"
  | "needsStartCard"
  | BeatRefusal;

/** The refusals a selection itself earns: cards drawn from the hand are always held. */
export type SelectionRefusal = Exclude<PlayRefusal, "exchangeOpen" | "notHeld">;

export type PassRefusal = "exchangeOpen" | "mustLead";

function beatRefusal(candidate: Combination, lastPlayed: Combination | null): BeatRefusal | null {
  if (!lastPlayed) return null;
  const higher = candidate.strength > lastPlayed.strength ? null : "tooLow";

  if (candidate.type === "royal_straight") {
    if (lastPlayed.type !== "royal_straight") return null;
    return candidate.cards.length === lastPlayed.cards.length ? higher : "wrongLength";
  }

  if (candidate.type === "bomb") {
    if (lastPlayed.type === "royal_straight") return "royalUnbeatable";
    return lastPlayed.type === "bomb" ? higher : null;
  }

  if (lastPlayed.type === "royal_straight") return "royalUnbeatable";
  if (lastPlayed.type === "bomb") return "bombOnly";
  if (candidate.type !== lastPlayed.type) return "wrongType";
  if (candidate.cards.length !== lastPlayed.cards.length) return "wrongLength";
  return higher;
}

function canPlay(
  candidate: Combination,
  lastPlayed: Combination | null
): boolean {
  return beatRefusal(candidate, lastPlayed) === null;
}

/**
 * Whether `seat` may play `cardIds` now, and the combination its own cards form
 * if so. Turn ownership is `applyMove`'s: here `seat` names whose hand to read,
 * not a claim that it is on move. A repeated id is the one card it names.
 */
function checkPlay(
  state: GameState,
  seat: number,
  cardIds: string[]
): PlayCheck {
  if (state.exchangePhase?.kind === "open") return { ok: false, code: "exchangeOpen" };
  const hand = state.players[seat]?.hand ?? [];
  const wanted = new Set(cardIds);
  const cards = hand.filter((card) => wanted.has(card.id));
  if (cards.length !== wanted.size) return { ok: false, code: "notHeld" };
  return checkSelection(cards, tableDemand(state));
}

export type PlayCheck = { ok: true; combo: Combination } | { ok: false; code: PlayRefusal };

export type SelectionCheck =
  | { ok: true; combo: Combination }
  | { ok: false; code: SelectionRefusal };

/** What the seat on move must answer. */
export interface TableDemand {
  /** The combination to beat; null when the seat on move leads. */
  toBeat: Combination | null;
  /** A card the play must contain: the opening card, else null. */
  mustInclude: Card | null;
}

export function tableDemand(state: Pick<GameState, "lastPlayedCombination" | "openingCard">): TableDemand {
  return { toBeat: state.lastPlayedCombination, mustInclude: state.openingCard };
}

/** `checkPlay` past the seat: whether these cards, already known held, answer this demand. */
export function checkSelection(cards: Card[], demand: TableDemand): SelectionCheck {
  const combo = buildCombination(cards);
  if (!combo) return { ok: false, code: "notACombination" };
  const required = demand.mustInclude;
  if (required && !cards.some((card) => card.id === required.id)) {
    return { ok: false, code: "needsStartCard" };
  }
  const refusal = beatRefusal(combo, demand.toBeat);
  return refusal ? { ok: false, code: refusal } : { ok: true, combo };
}

/** Whether the seat on move may pass now. Turn ownership is `applyMove`'s, as in `checkPlay`. */
function checkPass(state: GameState): { ok: true } | { ok: false; code: PassRefusal } {
  if (state.exchangePhase?.kind === "open") return { ok: false, code: "exchangeOpen" };
  if (state.lastPlayedCombination === null) return { ok: false, code: "mustLead" };
  return { ok: true };
}

export type Move =
  | { kind: "play"; cardIds: string[] }
  | { kind: "pass" }
  | { kind: "giveback"; cardId: string };

export type AppliedMove =
  | { kind: "play"; seat: number; combo: Combination }
  | { kind: "pass"; seat: number }
  | { kind: "giveback"; seat: number; card: Card };

/** Why a move is refused, in the order `applyMove` asks. */
export type MoveRefusal =
  | "roundOver"
  | "exchangeOpen"
  | "noExchange"
  | "notExchangeWinner"
  | "notYourTurn"
  | "notHeld"
  | SelectionRefusal
  | "mustLead"
  | "notGiveable";

/** A refusal leaves the state untouched. */
export type MoveResult =
  | { ok: true; state: GameState; move: AppliedMove }
  | { ok: false; code: MoveRefusal };

/** Who must act now: the exchange winner while an exchange is open, else the turn holder. */
export function actingSeat(state: GameState): number {
  return state.exchangePhase?.kind === "open" ? state.exchangePhase.winnerIdx : state.currentTurnIndex;
}

/** `seat` is the transport's claim of who is acting; it is checked here, never trusted. */
export function applyMove(state: GameState, seat: number, move: Move): MoveResult {
  if (state.roundOver) return { ok: false, code: "roundOver" };
  const exchange = state.exchangePhase?.kind === "open" ? state.exchangePhase : null;
  if (move.kind === "giveback") {
    if (!exchange) return { ok: false, code: "noExchange" };
    if (seat !== exchange.winnerIdx) return { ok: false, code: "notExchangeWinner" };
  } else if (exchange) {
    return { ok: false, code: "exchangeOpen" };
  }
  if (seat !== actingSeat(state)) return { ok: false, code: "notYourTurn" };

  const seq = state.lastMove.seq + 1;
  switch (move.kind) {
    case "play": {
      const check = checkPlay(state, seat, move.cardIds);
      if (!check.ok) return check;
      const next = processPlay(state, check.combo);
      next.lastMove = { seq, kind: "play", seat };
      return { ok: true, state: next, move: { kind: "play", seat, combo: check.combo } };
    }
    case "pass": {
      const check = checkPass(state);
      if (!check.ok) return check;
      const next = processPass(state);
      next.lastMove = { seq, kind: "pass", seat, closedTrick: next.lastPlayedCombination === null };
      return { ok: true, state: next, move: { kind: "pass", seat } };
    }
    case "giveback": {
      const hand = state.players[seat]?.hand ?? [];
      const card = hand.find((held) => held.id === move.cardId);
      if (!card) return { ok: false, code: "notHeld" };
      const offered = getValidGivebackCards(hand, exchange?.cardFromLoser.id);
      if (!offered.some((c) => c.id === card.id)) return { ok: false, code: "notGiveable" };
      const next = processExchangeChoice(state, card.id);
      next.lastMove = { seq, kind: "giveback", seat };
      return { ok: true, state: next, move: { kind: "giveback", seat, card } };
    }
  }
}

// ─── Complete, correct valid-play enumeration ─────────────────────────────────
// Handles any hand size by enumerating by combination structure,
// not bitmask, so no hand size is a special case.

/** One play per type, length and strength; which cards of the hand can be played is `cardIdsInLegalPlays`. */
export function getAllValidPlays(hand: Card[], demand: TableDemand): Combination[] {
  return validPlays(hand, demand.toBeat, demand.mustInclude ? [demand.mustInclude] : []);
}

/** Turn-blind, as `getAllValidPlays` is: whether the seat is on move stays the caller's to ask. */
export function cardIdsInLegalPlays(hand: Card[], demand: TableDemand): Set<string> {
  const required = demand.mustInclude ? [demand.mustInclude] : [];
  const held = new Set(validPlays(hand, demand.toBeat, required).flatMap((play) => play.cards.map((card) => card.id)));
  for (const card of hand) {
    if (!held.has(card.id) && validPlays(hand, demand.toBeat, [...required, card]).length > 0) held.add(card.id);
  }
  return held;
}

/**
 * The legal plays that hold the touched card, for a second tap to walk through: straights first
 * (plain before royal), then fewer cards, then lower strength. Empty when the card is not in the
 * hand or nothing legal holds it; a pass is never an option. Turn-blind, as `getAllValidPlays` is.
 */
export function completionsAround(hand: Card[], demand: TableDemand, touchedId: string): Combination[] {
  const touched = hand.find((card) => card.id === touchedId);
  if (!touched) return [];
  const required = demand.mustInclude ? [demand.mustInclude, touched] : [touched];
  const rank = (play: Combination) => (play.type === "straight" ? 0 : play.type === "royal_straight" ? 1 : 2);
  return validPlays(hand, demand.toBeat, required).sort(
    (a, b) => rank(a) - rank(b) || a.cards.length - b.cards.length || a.strength - b.strength
  );
}

function validPlays(hand: Card[], lastPlayed: Combination | null, required: Card[]): Combination[] {
  const plays: Combination[] = [];
  const seen = new Set<string>();

  // `canPlay` discriminates on type, length and strength and on nothing else,
  // and the strength chain is suit-blind, so entries agreeing on all three are
  // interchangeable for legality. Deduping here rather than per arm is what
  // makes that hold for the arms not yet written.
  function tryAdd(selected: Card[]): void {
    if (!selected.length) return;
    if (!required.every((r) => selected.some((c) => c.id === r.id))) return;
    const combo = buildCombination(selected);
    if (!combo || !canPlay(combo, lastPlayed)) return;
    const key = `${combo.type}:${combo.cards.length}:${combo.strength}`;
    if (seen.has(key)) return;
    seen.add(key);
    plays.push(combo);
  }

  const nj = hand.filter((c) => !c.isJoker);

  const byRank = new Map<string, Card[]>();
  for (const c of nj) {
    const g = byRank.get(c.rank) ?? [];
    g.push(c);
    byRank.set(c.rank, g);
  }

  for (const c of hand) tryAdd([c]);

  for (const group of byRank.values()) {
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++)
        tryAdd([group[i], group[j]]);
  }

  for (const group of byRank.values()) {
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++)
        for (let k = j + 1; k < group.length; k++)
          tryAdd([group[i], group[j], group[k]]);
  }

  for (const group of byRank.values()) {
    if (group.length >= 4) tryAdd(group.slice(0, 4));
  }

  // ── Straights ───────────────────────────────────────────────────────────
  // Enumerate by straight position, not by slicing a sorted array: a duplicate
  // rank in the span would poison every window containing it, hiding legal
  // straights such as 3-4-5-6-7 within 3,4,5,5,6,7.
  //
  // Bucketed by straight face value 1..14 (Ace fills both 1 and 14; a run caps
  // at 13 so it cannot use the Ace twice). One card per value is enough for a
  // plain straight — but an all-one-suit pick would classify as ROYAL, so a
  // mixed-suit card is preferred. Royal straights are enumerated per suit.
  for (const groups of enumerateStraightWindows(nj)) {
    tryAdd(selectStraightCards(groups, required));
  }
  for (const suit of SUITS) {
    const suited = nj.filter((c) => c.suit === suit);
    if (suited.length < STRAIGHT_MIN_LEN) continue;
    for (const groups of enumerateStraightWindows(suited)) {
      tryAdd(selectStraightCards(groups, required));
    }
  }

  return plays;
}

const STRAIGHT_MIN_VALUE = 1; // Ace low
const STRAIGHT_MAX_VALUE = 14; // Ace high

/**
 * Buckets non-joker cards by straight face value. The Ace is filed under both
 * 1 (low) and 14 (high) so both orientations are reachable from one map.
 */
function bucketByStraightValue(cards: Card[]): Map<number, Card[]> {
  const byValue = new Map<number, Card[]>();
  const push = (value: number, card: Card) => {
    const group = byValue.get(value);
    if (group) group.push(card);
    else byValue.set(value, [card]);
  };
  for (const card of cards) {
    if (card.isJoker) continue;
    const low = getStraightFaceValue(card.rank, false);
    if (low !== null) push(low, card);
    if (card.rank === "A") push(STRAIGHT_MAX_VALUE, card);
  }
  return byValue;
}

/**
 * Every contiguous run of 5..13 straight positions that the given cards can
 * fill, yielded as the list of candidate cards per position.
 *
 * At most 14 starts x 9 lengths = 126 windows, so this stays far below a
 * millisecond even for the widest hand the deal produces.
 */
function* enumerateStraightWindows(cards: Card[]): Generator<Card[][]> {
  const byValue = bucketByStraightValue(cards);
  for (let start = STRAIGHT_MIN_VALUE; start <= STRAIGHT_MAX_VALUE; start++) {
    if (!byValue.has(start)) continue;
    const run: Card[][] = [];
    for (let value = start; value <= STRAIGHT_MAX_VALUE; value++) {
      const group = byValue.get(value);
      if (!group) break;
      run.push(group);
      if (run.length > STRAIGHT_MAX_LEN) break;
      if (run.length >= STRAIGHT_MIN_LEN) yield [...run];
    }
  }
}

/**
 * Picks one card per straight position. A `required` card (the 3♠ opening, or
 * the card `cardIdsInLegalPlays` asks about) wins its position outright.
 * Otherwise a mixed-suit selection is preferred so the play is a plain
 * straight; the all-one-suit variants are produced by the per-suit royal pass
 * instead.
 */
function selectStraightCards(groups: Card[][], required: Card[]): Card[] {
  const isRequired = (card: Card) => required.some((r) => r.id === card.id);
  const picked = groups.map((group) => group.find(isRequired) ?? group[0]);

  const suit = picked[0].suit;
  if (picked.every((c) => c.suit === suit)) {
    for (let i = 0; i < groups.length; i++) {
      if (isRequired(picked[i])) continue;
      const alt = groups[i].find((c) => c.suit !== suit);
      if (alt) {
        picked[i] = alt;
        break;
      }
    }
  }
  return picked;
}

// ─── Game state processing ────────────────────────────────────────────────────

/**
 * Places the one seat still holding cards when the round ends
 * (docs/GAME-RULES.md §9) as last. Every seat must end up in `finishingOrder`: the
 * scoreboard awards from it and the stats writer records from it, so a missing
 * seat is a player who silently played no round. Mutates `state` — callers hold
 * a clone.
 */
function placeLastSeat(state: GameState): void {
  const last = state.players.find((p) => p.hand.length > 0 && p.finishPosition === undefined);
  if (!last) return;
  last.finishPosition = state.finishingOrder.length + 1;
  state.finishingOrder.push(last.id);
}

/**
 * The engine's own floor under a play. Every caller gates as well — the server
 * by seat, the offline context before it commits, and a bot play is legal by
 * construction — but a caller that forgot would otherwise strip cards a hand
 * never held and leave the state quietly wrong rather than loudly refused.
 *
 * Turn ownership is `applyMove`'s, which checks the transport's claim of the
 * acting seat against `actingSeat`. What this checks is what `checkPlay` checks
 * for the seat on move, and that the shape it claims is the shape its own cards
 * actually form.
 *
 * `combination.type`/`.strength` are re-derived from `.cards` rather than
 * trusted as given: a caller could otherwise claim any shape for any cards,
 * and `canPlay` compares only the claim.
 */
function assertPlayable(state: GameState, combination: Combination): void {
  const player = state.players[state.currentTurnIndex];
  if (!player) {
    throw new Error(`no player on seat ${state.currentTurnIndex}`);
  }
  if (combination.cards.length === 0) {
    throw new Error(`${player.name} played nothing`);
  }
  const played = combination.cards.map((c) => c.id);
  // Membership alone passes `[7s,7s,7s,7s]` as a bomb: every id is held, once.
  if (new Set(played).size !== played.length) {
    throw new Error(`${player.name} played ${played.join(", ")}, which repeats a card`);
  }
  const check = checkPlay(state, state.currentTurnIndex, played);
  if (!check.ok) {
    throw new Error(refusalMessage(check.code, player, combination, state));
  }
  if (check.combo.type !== combination.type || check.combo.strength !== combination.strength) {
    throw new Error(`${played.join(", ")} is not a ${combination.type}`);
  }
}

function refusalMessage(
  code: PlayRefusal,
  player: Player,
  combination: Combination,
  state: GameState
): string {
  const played = combination.cards.map((c) => c.id);
  switch (code) {
    case "exchangeOpen":
      return `${player.name} cannot play while the exchange is open`;
    case "notHeld": {
      const held = new Set(player.hand.map((c) => c.id));
      return `${player.name} does not hold ${played.filter((id) => !held.has(id)).join(", ")}`;
    }
    case "notACombination":
      return `${played.join(", ")} is not a ${combination.type}`;
    case "needsStartCard":
      return `${player.name} must open with ${state.openingCard!.id}`;
    default:
      return `${combination.type} of ${combination.cards.length} does not beat the table`;
  }
}

function processPlay(state: GameState, combination: Combination): GameState {
  assertPlayable(state, combination);

  const newState = structuredClone(state);
  const player = newState.players[newState.currentTurnIndex];

  // Both paths route every play through here — the server online, the client
  // itself offline — so the tally is written once and cannot drift between them.
  const tally = newState.playedRanks;
  combination.cards.forEach((played) => {
    player.hand = player.hand.filter((c) => c.id !== played.id);
    tally[getRankStrength(played.rank)] += 1;
  });
  newState.playedRanks = tally;

  newState.lastPlayedCombination = combination;
  newState.lastPlayedBy = newState.currentTurnIndex;
  newState.passCount = 0;
  newState.openingCard = null;

  if (player.hand.length === 0) {
    const position = newState.finishingOrder.length + 1;
    player.finishPosition = position;
    newState.finishingOrder.push(player.id);

    const activePlayers = newState.players.filter((p) => p.hand.length > 0);

    if (activePlayers.length <= 1) {
      placeLastSeat(newState);
      newState.roundOver = true;
      return newState;
    }
  }

  newState.currentTurnIndex = getNextActivePlayer(newState);
  return newState;
}

/**
 * Consecutive passes that close a trick: every OTHER player still holding
 * cards. A last player who has gone out is no longer among them, so every
 * remaining active player must be given a chance to answer — hence no −1
 * there. `lib/game/replay.ts` reads the same threshold to fold a stored log back
 * into a pile, which is why it is exported rather than inline.
 */
export function passesToCloseTrick(activeCount: number, lastPlayerStillActive: boolean): number {
  return Math.max(1, lastPlayerStillActive ? activeCount - 1 : activeCount);
}

function processPass(state: GameState): GameState {
  // A player leading a new trick must play something — passing is not a legal
  // move for them. The engine is the server-authoritative path, so it refuses
  // here rather than relying on the UI. State is returned untouched.
  if (!checkPass(state).ok) return state;

  const newState = structuredClone(state);
  newState.passCount += 1;

  const activeCount = newState.players.filter((p) => p.hand.length > 0).length;
  const lastPlayer = newState.players[newState.lastPlayedBy];
  const passesNeeded = passesToCloseTrick(
    activeCount,
    !!lastPlayer && lastPlayer.hand.length > 0
  );

  if (newState.passCount >= passesNeeded) {
    newState.lastPlayedCombination = null;
    newState.passCount = 0;

    const lastWinner = newState.players[newState.lastPlayedBy];
    if (lastWinner && lastWinner.hand.length > 0) {
      newState.currentTurnIndex = newState.lastPlayedBy;
    } else {
      newState.currentTurnIndex = getNextActivePlayer({
        ...newState,
        currentTurnIndex: newState.lastPlayedBy,
      });
    }
  } else {
    newState.currentTurnIndex = getNextActivePlayer(newState);
  }

  return newState;
}

function getNextActivePlayer(state: GameState): number {
  const total = state.players.length;
  let next = (state.currentTurnIndex - 1 + total) % total;
  let attempts = 0;
  while (state.players[next].hand.length === 0 && attempts < total) {
    next = (next - 1 + total) % total;
    attempts++;
  }
  return next;
}

export function getCardDisplayRank(rank: Rank): string {
  if (rank === "joker_colored") return "JKR";
  if (rank === "joker_bw") return "JKR";
  return rank;
}

export function getSuitSymbol(suit: Suit | null): string {
  if (!suit) return "";
  const symbols: Record<Suit, string> = {
    hearts: "♥",
    diamonds: "♦",
    clubs: "♣",
    spades: "♠",
  };
  return symbols[suit];
}

const EXCHANGE_VALID_RANKS: Rank[] = ["3","4","5","6","7","8","9","10"];

function processExchangeChoice(state: GameState, cardId: string): GameState {
  const phase = state.exchangePhase;
  if (phase?.kind !== "open") return state;
  const { winnerIdx, loserIdx, cardFromLoser } = phase;
  const newState = structuredClone(state);
  const winnerHand = newState.players[winnerIdx].hand;
  const cardIdx = winnerHand.findIndex((c) => c.id === cardId);
  if (cardIdx < 0) return state;
  const card = winnerHand[cardIdx];
  const offered = getValidGivebackCards(winnerHand, cardFromLoser.id);
  if (!offered.some((c) => c.id === card.id)) {
    return state;
  }

  newState.players[winnerIdx].hand = winnerHand.filter((_, i) => i !== cardIdx);
  newState.players[loserIdx].hand = sortHand([...newState.players[loserIdx].hand, card]);
  newState.currentTurnIndex = loserIdx;
  newState.lastPlayedBy = loserIdx;
  newState.exchangePhase = { kind: "settled", winnerIdx, loserIdx, cardFromLoser, cardToLoser: card };
  return newState;
}

/**
 * Cards the round winner may hand back to the loser (docs/GAME-RULES.md §10): any card ranked 3
 * through 10 other than the one just handed over. Empty is nothing to give, and the exchange
 * settles one-way.
 */
export function getValidGivebackCards(hand: Card[], excludeCardId?: string): Card[] {
  return hand.filter((c) => c.id !== excludeCardId && EXCHANGE_VALID_RANKS.includes(c.rank));
}

/**
 * False for an open exchange whose winner holds nothing to give back. No deal produces one, so it
 * can only arrive by restore, and both restore seams refuse it rather than seat a table nobody can
 * move.
 */
export function exchangeIsSatisfiable(state: GameState): boolean {
  const phase = state.exchangePhase;
  if (phase?.kind !== "open" || state.roundOver) return true;
  const winner = state.players[phase.winnerIdx];
  return winner !== undefined && getValidGivebackCards(winner.hand, phase.cardFromLoser.id).length > 0;
}

function loserHasBothJokers(hand: Card[]): boolean {
  return (
    hand.some((c) => c.rank === "joker_colored") &&
    hand.some((c) => c.rank === "joker_bw")
  );
}

function getBestCardFromHand(hand: Card[]): Card | undefined {
  if (hand.length === 0) return undefined;
  return [...hand].sort((a, b) => cardStrength(b) - cardStrength(a))[0];
}

/**
 * Whether the round's opening play is still to come — the moment
 * `startReason` describes, and the only one it may be announced in.
 *
 * The turn index matching the opener does not answer this: `startReason` labels
 * the whole round and is never cleared, and the opener takes the lead again
 * every round they win. `openingCard` does not either — only a start-card
 * deal sets one; a round dealt after a lost round opens with none. What every
 * deal empties and every play writes is the rank tally, so an empty one is the
 * state's own word for "nobody has played this round yet". A round persisted before the tally existed has none, and reads as
 * past its opening: a missing announcement costs less than one over a live round.
 *
 * True during the round-winner's exchange choice only by accident of index —
 * `currentTurnIndex` still names the exchange's actor there, which for
 * `lost_round` differs from `startReason.playerIdx` and for `won_no_exchange`
 * (no exchange) already matches it. Shared with the server, which reads it to
 * grant the opener's first turn a longer AFK window (#830) — the same
 * condition, not a second one kept in step by hand.
 */
export function openingIsPending(state: {
  currentTurnIndex: number;
  roundOver: boolean;
  startReason?: { playerIdx: number };
  playedRanks: number[];
}): boolean {
  if (state.roundOver || state.startReason === undefined) return false;
  if (state.currentTurnIndex !== state.startReason.playerIdx) return false;
  return state.playedRanks.every((played) => played === 0);
}

/** Whether the round on the table is still as dealt: nobody has played into it. */
export function roundUnplayed(state: { roundOver: boolean; playedRanks: number[] }): boolean {
  if (state.roundOver) return false;
  return state.playedRanks.every((played) => played === 0);
}

/** Teams is 2-v-2 and only 2-v-2 (docs/GAME-RULES.md §11). */
export const TEAMS_PLAYER_COUNT = 4;

export function modeFits(gameMode: GameMode, playerCount: number): boolean {
  return gameMode !== "teams" || playerCount === TEAMS_PLAYER_COUNT;
}

/**
 * The team a seat plays for. Partners sit opposite each other, so the teams
 * alternate around the table. Undefined for every match that is not a teams
 * match of exactly `TEAMS_PLAYER_COUNT` seats — an odd table has no 2-v-2 to
 * split into, and `resolveTeamMatch` would race a team against a single seat.
 */
export function teamForSeat(
  seat: number,
  playerCount: number,
  gameMode: GameMode
): "A" | "B" | undefined {
  if (gameMode !== "teams" || !modeFits(gameMode, playerCount)) return undefined;
  return seat % 2 === 0 ? "A" : "B";
}

/** The seat the next round deals from — one further round the table. */
function nextDealFirstSeat(firstSeat: number, playerCount: number): number {
  if (playerCount < 1) return 0;
  return (firstSeat + 1) % playerCount;
}

/**
 * The seat the *next deal* starts from — `docs/GAME-RULES.md` § Decisions's "Rotating
 * the deal" decision: a finished match resets to seat 0, an unfinished one
 * rotates one seat further. `matchOver` is the state *before* this deal —
 * the just-ended round's own verdict, true when it was also the match's
 * last one.
 */
export function dealFirstSeatFor(
  matchOver: boolean,
  currentSeat: number,
  playerCount: number
): number {
  return matchOver ? 0 : nextDealFirstSeat(currentSeat, playerCount);
}

export interface SeatSetup {
  name: string;
  type: PlayerType;
  personality?: BotPersonalityId;
}

/** How a round opens: the 3♠ holder leads, or last round's winner and loser exchange (docs/GAME-RULES.md §10). */
export type Opening = { kind: "startCard" } | { kind: "exchange"; winnerSeat: number; loserSeat: number };

const START_CARD_OPENING: Opening = { kind: "startCard" };

export interface RoundOptions {
  firstSeat?: number;
  opening?: Opening;
  /**
   * The deal, when the caller already has one: a played round can only be rebuilt by handing its
   * cards back in (`tests/integration/soakLogReplays.test.ts`). `random` is ignored when it is given.
   */
  dealt?: Card[][];
  random?: RandomSource;
}

function checkedDeal(dealt: Card[][], seatCount: number): Card[][] {
  if (dealt.length !== seatCount) {
    throw new Error(`a deal for ${seatCount} seats has ${dealt.length} hands`);
  }
  const seen = new Set<string>();
  for (const hand of dealt) {
    for (const card of hand) {
      if (seen.has(card.id)) throw new Error(`card ${card.id} is dealt twice`);
      seen.add(card.id);
    }
  }
  return dealt;
}

function dealtRound(
  players: Player[],
  gameMode: GameMode
): Omit<GameState, "currentTurnIndex" | "lastPlayedBy"> {
  return {
    players,
    lastPlayedCombination: null,
    playedRanks: emptyRankTally(),
    passCount: 0,
    gameMode,
    roundOver: false,
    finishingOrder: [],
    openingCard: null,
    lastMove: { seq: 0, kind: "deal" },
  };
}

function exchangeOpening(players: Player[], gameMode: GameMode, winnerIdx: number, loserIdx: number): GameState {
  const loser = players[loserIdx];
  if (loserHasBothJokers(loser.hand)) {
    return {
      ...dealtRound(players, gameMode),
      currentTurnIndex: winnerIdx,
      lastPlayedBy: winnerIdx,
      startReason: { type: "won_no_exchange", playerIdx: winnerIdx },
      exchangePhase: { kind: "twoJokers", winnerIdx, loserIdx },
    };
  }

  // The hand was just dealt, so it is never empty — the only case the helper has no card to return.
  const cardFromLoser = getBestCardFromHand(loser.hand)!;
  loser.hand = loser.hand.filter((c) => c.id !== cardFromLoser.id);
  players[winnerIdx].hand = sortHand([...players[winnerIdx].hand, cardFromLoser]);

  if (getValidGivebackCards(players[winnerIdx].hand, cardFromLoser.id).length === 0) {
    return {
      ...dealtRound(players, gameMode),
      currentTurnIndex: loserIdx,
      lastPlayedBy: loserIdx,
      startReason: { type: "lost_round", playerIdx: loserIdx },
      exchangePhase: { kind: "settled", winnerIdx, loserIdx, cardFromLoser },
    };
  }

  return {
    ...dealtRound(players, gameMode),
    currentTurnIndex: winnerIdx,
    lastPlayedBy: winnerIdx,
    startReason: { type: "lost_round", playerIdx: loserIdx },
    exchangePhase: { kind: "open", winnerIdx, loserIdx, cardFromLoser },
  };
}

/** The one deal, for every caller: seat `i` is `player_<i>`, on the team `teamForSeat` gives it. */
export function startRound(seats: readonly SeatSetup[], gameMode: GameMode, opts: RoundOptions = {}): GameState {
  const { firstSeat = 0, opening = START_CARD_OPENING, dealt, random } = opts;
  if (opening.kind === "exchange") {
    const { winnerSeat, loserSeat } = opening;
    const inRange = (seat: number) => Number.isInteger(seat) && seat >= 0 && seat < seats.length;
    if (!inRange(winnerSeat) || !inRange(loserSeat) || winnerSeat === loserSeat) {
      throw new Error(`no exchange between seats ${winnerSeat} and ${loserSeat} at ${seats.length} seats`);
    }
  }
  const hands = dealt ? checkedDeal(dealt, seats.length) : dealCards(seats.length, firstSeat, random).hands;

  const players: Player[] = seats.map((seat, i) => ({
    id: `player_${i}`,
    name: seat.name,
    hand: sortHand(hands[i]),
    type: seat.type,
    personality: seat.personality,
    team: teamForSeat(i, seats.length, gameMode),
    finishPosition: undefined,
  }));

  if (opening.kind === "exchange") {
    return exchangeOpening(players, gameMode, opening.winnerSeat, opening.loserSeat);
  }

  const { playerIdx: startIdx, openingCard } = findStartingPlayer(players);
  return {
    ...dealtRound(players, gameMode),
    currentTurnIndex: startIdx,
    lastPlayedBy: startIdx,
    openingCard,
    startReason: { type: "start_card", card: openingCard, playerIdx: startIdx },
  };
}

/**
 * How the round after `finished` opens. Only a round every seat finished names a real loser: a match
 * ended by the vote leaves 2 of 4 ranked, and the 2nd finisher would be read as the loser
 * (docs/GAME-RULES.md § Decisions).
 */
export function openingAfter(finished: GameState): Opening {
  const order = finished.finishingOrder;
  if (order.length !== finished.players.length) return START_CARD_OPENING;
  const seatOf = (id: string) => finished.players.findIndex((p) => p.id === id);
  const winnerSeat = seatOf(order[0]);
  const loserSeat = seatOf(order[order.length - 1]);
  if (winnerSeat === loserSeat) return START_CARD_OPENING;
  return { kind: "exchange", winnerSeat, loserSeat };
}

/** The seats `state` was dealt to, to deal them again. */
export function seatsOf(state: GameState): SeatSetup[] {
  return state.players.map(({ name, type, personality }) => ({ name, type, personality }));
}

// ─── Match scoring ────────────────────────────────────────────────────────────
// Pure, side-effect-free primitives. The server owns the cumulative totals and
// the persistence; this module only says what a round is worth and whether the
// match is over.

/**
 * Match point targets, in escalation order. The match is won by the first
 * player to reach the current target; if two or more reach it in the same round
 * the target escalates to the next entry. 51 is the last one — a tie there is
 * a draw.
 */
const MATCH_TARGETS: readonly number[] = [21, 31, 41, 51];

/** The short match's ladder at four seats, docs/GAME-RULES.md § Decisions "Short match". */
const SHORT_MATCH_TARGETS: readonly number[] = [11, 16, 21, 26];

/** One turn clock online and offline, `docs/GAME-RULES.md` § Decisions. */
export const TURN_TIMEOUT_MS = 30_000;

/**
 * The escalation ladder for a table of `playerCount` seats.
 *
 * `scoreRound` pays N−1 down to 0, so a round is worth 6 points at four seats,
 * 3 at three and 1 at two — a flat ladder therefore made a 1-v-1 match a
 * 27-round affair nobody finished. Scaling by (N−1)/3 keeps every count in
 * the 8-12 round band a match should land in, and leaves the four-player
 * values docs/GAME-RULES.md §12 documents untouched.
 */
export function targetsFor(playerCount: number, length: MatchLength): number[] {
  const ladder = length === "short" ? SHORT_MATCH_TARGETS : MATCH_TARGETS;
  return ladder.map((t) => Math.round((t * (playerCount - 1)) / 3));
}

interface MatchResolution {
  /** Match winner(s). Empty when the target merely escalated. */
  winners: string[];
  /** The new target to keep playing to, or null when the match has ended. */
  newTarget: number | null;
  /** True when the match ended tied at the final target. */
  isDraw: boolean;
}

/**
 * Points for finishing at 0-based `finishIndex` of `playerCount` seats: N−1 for the first, down to 0
 * (docs/GAME-RULES.md §12).
 */
export function placementPoints(finishIndex: number, playerCount: number): number {
  return Math.max(playerCount - 1 - finishIndex, 0);
}

/** Points for one round, by id; players absent from `finishingOrder` are absent from the result. */
function scoreRound(
  finishingOrder: string[],
  playerCount: number
): Record<string, number> {
  const scores: Record<string, number> = {};
  finishingOrder.forEach((id, i) => {
    scores[id] = placementPoints(i, playerCount);
  });
  return scores;
}

function addPlacementPoints(
  cumulative: Readonly<Record<string, number>>,
  points: Record<string, number>
): Record<string, number> {
  const merged: Record<string, number> = { ...cumulative };
  for (const [id, earned] of Object.entries(points)) {
    merged[id] = (merged[id] ?? 0) + earned;
  }
  return merged;
}

function nextMatchTarget(target: number, playerCount: number, length: MatchLength): number | null {
  return targetsFor(playerCount, length).find((t) => t > target) ?? null;
}

/**
 * Nobody at the target → null; one → they win; several → the target escalates, or at the final
 * rung the top score wins, shared top scores being a draw.
 */
function resolveMatch(
  cumulative: Record<string, number>,
  target: number,
  playerCount: number,
  length: MatchLength
): MatchResolution | null {
  const reached = Object.entries(cumulative)
    .filter(([, points]) => points >= target)
    .map(([id]) => id);

  if (reached.length === 0) return null;
  if (reached.length === 1) {
    return { winners: reached, newTarget: null, isDraw: false };
  }

  const escalated = nextMatchTarget(target, playerCount, length);
  if (escalated !== null) {
    return { winners: [], newTarget: escalated, isDraw: false };
  }

  const best = Math.max(...reached.map((id) => cumulative[id]));
  const winners = reached.filter((id) => cumulative[id] === best);
  return { winners, newTarget: null, isDraw: winners.length > 1 };
}

/** Sums each key's points onto its team. Keys absent from `teamOfKey` count for nobody. */
export function aggregateTeamScores(
  cumulative: Record<string, number>,
  teamOfKey: Record<string, string>
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const [key, team] of Object.entries(teamOfKey)) {
    totals[team] = (totals[team] ?? 0) + (cumulative[key] ?? 0);
  }
  return totals;
}

/**
 * GAME-RULES.md §11: the team races on its summed points; winners expand back to every member key
 * that may be named.
 */
function resolveTeamMatch(
  cumulative: Record<string, number>,
  teamOfKey: Record<string, string>,
  target: number,
  playerCount: number,
  length: MatchLength,
  nameable: (key: string) => boolean
): MatchResolution | null {
  // The ladder is the seated table's, not the two teams': a team races to the four-seat target on
  // the six points a four-seat round pays out.
  const resolution = resolveMatch(aggregateTeamScores(cumulative, teamOfKey), target, playerCount, length);
  if (!resolution) return null;

  const winningTeams = new Set(resolution.winners);
  return {
    ...resolution,
    winners: Object.entries(teamOfKey)
      .filter(([key, team]) => winningTeams.has(team) && nameable(key))
      .map(([key]) => key),
  };
}

/** How one seat scores. Offline every seat is its engine id; the server builds these from its roster. */
export interface SeatScoring {
  engineId: string;
  /** What the seat scores under; null: it scores for nobody. */
  key: string | null;
  team?: "A" | "B";
  /** May cross the target alone, or be named a winner. */
  crownable: boolean;
  /** A departed player's row: counts for the seat's team, never crownable. */
  frozenKey?: string;
}

export interface FoldRoundResult {
  /** What the round paid, by scoring key. */
  roundByKey: Record<string, number>;
  cumulative: Record<string, number>;
  /** What to play to next — escalated if this round tied at the old target. */
  target: number;
  over: boolean;
  winners: string[];
  isDraw: boolean;
}

/**
 * Folds a finished round into its match: awards the placement points, then escalates the target,
 * ends the match, or leaves it running. A `single` match ends here with no target involved — its
 * winner is whoever took the round, or in teams the team with more points, a tie being a draw
 * (docs/GAME-RULES.md §11, § Decisions).
 *
 * Every key accumulates. Only a key some seat lists as its crownable `key` may cross the target or be
 * named: frozen rows, a vacated `bot:<seat>` and a row nobody sits behind any more never are — the
 * disconnect policy of docs/GAME-RULES.md § Decisions.
 */
export function foldRound(
  round: { finishingOrder: string[]; playerCount: number; gameMode: GameMode; length: MatchLength },
  ledger: { cumulative: Readonly<Record<string, number>>; target: number },
  seats: readonly SeatScoring[]
): FoldRoundResult {
  const { finishingOrder, playerCount, gameMode, length } = round;
  const { target } = ledger;
  const seatOf = new Map(seats.map((s) => [s.engineId, s]));
  const keyOf = (engineId: string) => seatOf.get(engineId)?.key ?? null;
  const crownable = new Set(
    seats.flatMap((s) => (s.crownable && s.key !== null ? [s.key] : []))
  );

  const roundByKey: Record<string, number> = {};
  for (const [engineId, points] of Object.entries(scoreRound(finishingOrder, playerCount))) {
    const key = keyOf(engineId);
    if (key !== null) roundByKey[key] = points;
  }
  const cumulative = addPlacementPoints(ledger.cumulative, roundByKey);

  const teamOf: Record<string, string> = {};
  const teamOfKey: Record<string, string> = {};
  const frozen = new Set<string>();
  for (const s of seats) {
    if (s.team === undefined) continue;
    teamOf[s.engineId] = s.team;
    if (s.key !== null) teamOfKey[s.key] = s.team;
    if (s.frozenKey !== undefined) {
      teamOfKey[s.frozenKey] = s.team;
      frozen.add(s.frozenKey);
    }
  }
  const nameable = (key: string) => crownable.has(key) && !frozen.has(key);
  const teams = gameMode === "teams" && Object.keys(teamOfKey).length > 0;

  if (length === "single") {
    const championId = finishingOrder[0];
    if (gameMode === "teams" && championId !== undefined && teamOf[championId] !== undefined) {
      const teamPoints = aggregateTeamScores(scoreRound(finishingOrder, playerCount), teamOf);
      const best = Math.max(...Object.values(teamPoints));
      const topTeams = new Set(Object.keys(teamPoints).filter((team) => teamPoints[team] === best));
      const winners = Object.entries(teamOfKey)
        .filter(([key, team]) => topTeams.has(team) && nameable(key))
        .map(([key]) => key);
      return { roundByKey, cumulative, target, over: true, winners, isDraw: topTeams.size > 1 };
    }
    // The best-placed seat someone is still sitting in: `vacateSeat` keeps the departed player's
    // name, so announcing the top seat could credit the person who left.
    const championKey = finishingOrder.map(keyOf).find((key) => key !== null && crownable.has(key));
    return {
      roundByKey,
      cumulative,
      target,
      over: true,
      winners: championKey ? [championKey] : [],
      isDraw: false,
    };
  }

  const crownableCumulative: Record<string, number> = {};
  for (const [key, points] of Object.entries(cumulative)) {
    if (crownable.has(key)) crownableCumulative[key] = points;
  }
  const resolution = teams
    ? resolveTeamMatch(cumulative, teamOfKey, target, playerCount, length, nameable)
    : resolveMatch(crownableCumulative, target, playerCount, length);
  if (!resolution) {
    return { roundByKey, cumulative, target, over: false, winners: [], isDraw: false };
  }
  if (resolution.newTarget !== null) {
    return {
      roundByKey,
      cumulative,
      target: resolution.newTarget,
      over: false,
      winners: [],
      isDraw: false,
    };
  }
  return {
    roundByKey,
    cumulative,
    target,
    over: true,
    winners: resolution.winners,
    isDraw: resolution.isDraw,
  };
}

/**
 * Ends a round nobody is left to play: `winnerSeat` takes it, and every seat still holding cards is
 * placed behind them — closest to finishing first, seat order as a stable tiebreak. Every seat must
 * reach `finishingOrder`: the scoreboard awards from it and the stats writer reads it. Seats that
 * already emptied their hand keep the position they earned.
 */
export function concedeRound(state: GameState, winnerSeat?: number): GameState {
  const players = state.players.map((p) => ({ ...p }));
  const finishingOrder = [...state.finishingOrder];
  const place = (seat: number) => {
    const player = players[seat];
    if (!player || player.finishPosition !== undefined) return;
    player.finishPosition = finishingOrder.length + 1;
    finishingOrder.push(player.id);
  };

  if (winnerSeat !== undefined) place(winnerSeat);
  players
    .map((player, seat) => ({ player, seat }))
    .filter(({ player }) => player.finishPosition === undefined)
    .sort((a, b) => a.player.hand.length - b.player.hand.length || a.seat - b.seat)
    .forEach(({ seat }) => place(seat));

  return { ...state, players, finishingOrder, roundOver: true };
}

// ─── Match length ─────────────────────────────────────────────────────────────

/**
 * How long a match runs.
 *
 * - `match` — the canonical Murlan match (docs/GAME-RULES.md §12): first to
 *   `targetsFor(playerCount, "match")[0]`, escalating on a tie at the target.
 * - `short` — the same race on `SHORT_MATCH_TARGETS`.
 * - `single` — one round and done.
 *
 * In the order a table is offered them; the first is the default.
 */
export const MATCH_LENGTHS = ["match", "short", "single"] as const;
export type MatchLength = (typeof MATCH_LENGTHS)[number];
export const DEFAULT_MATCH_LENGTH: MatchLength = MATCH_LENGTHS[0];

/** The target a match of this many seats and this length opens on — the first rung of `targetsFor`. */
export function firstTargetFor(playerCount: number, length: MatchLength): number {
  const [target] = targetsFor(playerCount, length);
  if (target === undefined) throw new Error(`targetsFor(${playerCount}) returned no targets`);
  return target;
}
