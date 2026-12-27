// Bot heuristics. `lib/game/autoMove.ts` is the only module that calls into this one
// (`tests/engine/matchState.test.ts`); relative imports for the same reason it gives.
import { getBotPersonality } from "./botPersonalities.ts";
import type { BotPersonalityId } from "./botPersonalities.ts";
import {
  cardStrength,
  DECK_BY_STRENGTH,
  dealtHandSize,
  emptyRankTally,
  getAllValidPlays,
  getRankStrength,
  getValidGivebackCards,
  isBombOrRoyal,
  RANK_SLOTS,
  sortHand,
  tableDemand,
  teamForSeat,
} from "./gameEngine.ts";
import { turnsLeft } from "./turnsLeft.ts";
import type {
  BotDifficulty,
  Card,
  Combination,
  ExchangePhase,
  GameState,
  TableDemand,
} from "./gameEngine.ts";

/**
 * How many cards stronger than `strength` are neither played nor in `myHand` —
 * that is, how many could still beat it in someone else's hand.
 *
 * At two seats twenty-six cards are never dealt (`dealCards` excludes them), so they
 * are counted here as outstanding. That errs towards caution — the bot may hold
 * back a card that was actually unbeatable — and never towards over-confidence,
 * which is the only direction that loses a round it should have won.
 */
export function outstandingAbove(
  strength: number,
  played: number[],
  myHand: Card[]
): number {
  const out = outstandingTally(played, myHand);
  let total = 0;
  for (let i = strength + 1; i < RANK_SLOTS; i++) total += out[i];
  return total;
}

/** How many of each rank are neither played nor in `myHand`. */
function outstandingTally(played: number[], myHand: Card[]): number[] {
  const mine = emptyRankTally();
  for (const card of myHand) mine[getRankStrength(card.rank)] += 1;
  return DECK_BY_STRENGTH.map((total, i) =>
    Math.max(0, total - played[i] - mine[i])
  );
}

/**
 * Whether four of some rank are still unaccounted for, so an opponent could be
 * holding a bomb.
 *
 * `docs/GAME-RULES.md` §7.2: a bomb beats any single, pair, triple or straight of any
 * size, at any time — including a joker played as a single. So rank alone never
 * makes a card safe, and this is the half a tally can still answer exactly.
 */
export function bombPossible(played: number[], myHand: Card[]): boolean {
  const out = outstandingTally(played, myHand);
  return out.some((n, i) => DECK_BY_STRENGTH[i] === 4 && n === 4);
}

/** The hand without the cards of any royal straight it holds; the hand itself when it holds none. */
function outsideRoyals(hand: Card[], legalLead: Combination[] | null): Card[] {
  const royals = (legalLead ?? getAllValidPlays(hand, { toBeat: null, mustInclude: null })).filter(
    (p) => p.type === "royal_straight"
  );
  if (royals.length === 0) return hand;
  const held = new Set(royals.flatMap((r) => r.cards.map((c) => c.id)));
  return hand.filter((c) => !held.has(c.id));
}

/**
 * Drops every play that spends a card of a held royal straight without being one
 * (`docs/GAME-RULES.md` §7.3); the royals themselves stay candidates.
 *
 * The rest are enumerated from `spare`, never filtered out of `plays`: `getAllValidPlays` returns
 * one play per strength, and the copy it returns may be the royal's.
 *
 * Whether to drop is decided on the royal-free plays alone. The royal is nearly always
 * legal, so counting it would make "nothing else left" never true and turn every forced
 * split into spending the whole royal. When no royal-free play exists (including an
 * opening whose mandatory 3♠ is in the royal) every play stays.
 */
function keepingRoyals(plays: Combination[], spare: Card[], demand: TableDemand): Combination[] {
  const free = getAllValidPlays(spare, demand);
  if (free.length === 0) return plays;
  return [...free, ...plays.filter((p) => p.type === "royal_straight")];
}

function without(hand: Card[], play: Combination): Card[] {
  const spent = new Set(play.cards.map((c) => c.id));
  return hand.filter((c) => !spent.has(c.id));
}

/** A straight may run through a held bomb when the hand empties in at least this many plays fewer for it. */
const BOMB_WORTH_TURNS = 2;

/**
 * Drops every play that spends part of a held bomb, but for a straight that saves enough plays to be
 * worth one; `plays` itself when a lead would be left with bombs alone.
 */
function keepingBombs(plays: Combination[], hand: Card[], spare: Card[], isNewTrick: boolean): Combination[] {
  const tally = emptyRankTally();
  for (const card of spare) tally[getRankStrength(card.rank)] += 1;
  const bombs = tally.filter((n) => n === 4).length;
  if (bombs === 0) return plays;
  const inBomb = (c: Card) => tally[getRankStrength(c.rank)] === 4;
  const turnsWhole = bombs + turnsLeft(hand.filter((c) => !inBomb(c)));
  const worthIt = (p: Combination) =>
    p.type === "straight" && 1 + turnsLeft(without(hand, p)) + BOMB_WORTH_TURNS <= turnsWhole;
  const whole = plays.filter((p) => isBombOrRoyal(p) || !p.cards.some(inBomb) || worthIt(p));
  return whole.length === 0 || (isNewTrick && whole.every(isBombOrRoyal)) ? plays : whole;
}

/** What one more play to empty the hand costs, in steps of card strength. */
const TURN_COST = 8;

/** The answer that leaves the hand closest to empty, a lower card breaking near ties. */
function cheapestForTheHand(plays: Combination[], hand: Card[]): Combination {
  const cost = (play: Combination) => TURN_COST * turnsLeft(without(hand, play)) + play.strength;
  return plays.map((play) => ({ play, cost: cost(play) })).reduce((a, b) => (b.cost < a.cost ? b : a)).play;
}

/** The round is young while every opponent still holds this share of the dealt hand: a royal is kept, not spent on a lone answer. */
export const EARLY_ROUND_HAND_SHARE = 0.75;

/** The hard tier lets a trick go rather than bomb it while every opponent holds more cards than this. */
export const BOMB_HELD_ABOVE = 6;

function scorePlayForDump(play: Combination): number {
  const cardCount = play.cards.length;
  const hasHighCards = play.cards.some((c) => c.rank === "2" || c.isJoker);
  const avgStrength = play.strength / Math.max(cardCount, 1);
  return cardCount * 3 - avgStrength * 0.3 - (hasHighCards ? 5 : 0);
}

/** Plain bombs by rank, then royal straights by strength: a royal outranks every bomb. */
function byBombRank(a: Combination, b: Combination): number {
  return Number(a.type === "royal_straight") - Number(b.type === "royal_straight") || a.strength - b.strength;
}

/** Longest first, then weakest: the plain way to lead a set. */
function byLength(a: Combination, b: Combination): number {
  return b.cards.length - a.cards.length || a.strength - b.strength;
}

/** Spends a card worth hoarding: a 2, a joker, or a whole bomb. */
function isPremiumPlay(play: Combination): boolean {
  return isBombOrRoyal(play) || play.cards.some((c) => c.rank === "2" || c.isJoker);
}

/**
 * The play to make when hoarding: shedding as many cards as possible on a
 * lead, answering as cheaply as possible otherwise. `null` when every legal
 * play is premium.
 */
function cheapestPlain(plays: Combination[], isNewTrick: boolean): Combination | null {
  const plain = plays.filter((p) => !isPremiumPlay(p));
  if (plain.length === 0) return null;
  return [...plain].sort(isNewTrick ? byLength : (a, b) => a.strength - b.strength)[0];
}

/**
 * Applies a personality's two knobs to the strategy tier's choice. Both only
 * re-rank plays the tier already had in hand, so nothing here can produce an
 * illegal play — `plays` is `getAllValidPlays`' output, untouched.
 */
export function applyPersonality(
  choice: Combination | null,
  plays: Combination[],
  isNewTrick: boolean,
  traits: { aggression: number; unpredictability: number; difficulty: BotDifficulty },
  rng: () => number
): Combination | null {
  let result = choice;

  if (result === null) {
    // The tier would pass. An aggressive personality contests the trick instead.
    // Leading a trick is never a pass, so this only ever runs when responding.
    if (!isNewTrick && rng() < traits.aggression) {
      // Strength only compares within a shape, so answer in kind before
      // reaching for a bomb — the tier's emergency branch owns those.
      const inKind = plays.filter((p) => !isBombOrRoyal(p));
      const pool = inKind.length > 0 ? inKind : plays;
      const plain = pool.filter((p) => !isPremiumPlay(p));
      result = [...(plain.length > 0 ? plain : pool)].sort(byBombRank)[0] ?? null;
    }
  } else if (isPremiumPlay(result) && rng() >= traits.aggression) {
    result = cheapestPlain(plays, isNewTrick) ?? result;
  }

  if (result && rng() < traits.unpredictability) {
    const self = result;
    const alts = plays.filter(
      (p) => p !== self && p.type === self.type && p.cards.length === self.cards.length
    );
    if (alts.length > 0) {
      result = alts[Math.min(alts.length - 1, Math.floor(rng() * alts.length))];
    }
  }

  // Last, below the unpredictability knob: that knob swaps a play for a
  // same-shape alternative, premium ones included, so a floor placed any
  // earlier is overwritten by it.
  if (traits.difficulty === "hard" && result && isPremiumPlay(result)) {
    result = cheapestPlain(plays, isNewTrick) ?? result;
  }

  return result;
}

/** The seat across the table, or `undefined` in any match without teams. */
function partnerSeat(state: GameState, seat: number): number | undefined {
  const count = state.players.length;
  const team = teamForSeat(seat, count, state.gameMode);
  if (team === undefined) return undefined;
  const partner = state.players.findIndex(
    (_, i) => i !== seat && teamForSeat(i, count, state.gameMode) === team
  );
  return partner === -1 ? undefined : partner;
}

/** What a bot at `seat` is allowed to read about the rest of the table. */
export function opponentsOf(
  state: GameState,
  seat: number
): { handCounts: number[]; partnerHoldsTop: boolean } {
  const partner = partnerSeat(state, seat);
  const handCounts = state.players
    .filter((_, i) => i !== seat && i !== partner)
    .map((p) => p.hand.length);
  return {
    // `Math.min()` of nothing is Infinity, which reads as "no one is close".
    handCounts: handCounts.length > 0 ? handCounts : [0],
    // Two things stop "my partner played last" from meaning "my partner holds
    // the trick": `lastPlayedBy` still names the winner once everyone has
    // passed, and `processPass` gives the lead to the next seat *still holding
    // cards*, so a partner who has gone out would hand it to an opponent.
    partnerHoldsTop:
      partner !== undefined &&
      state.lastPlayedBy === partner &&
      state.lastPlayedCombination !== null &&
      (state.players[partner]?.hand.length ?? 0) > 0,
  };
}

/** The Jokers the both-jokers exception shows the whole table (docs/GAME-RULES.md §10). */
const SHOWN_JOKERS: Card[] = [
  { id: "joker_bw", suit: null, rank: "joker_bw", isJoker: true },
  { id: "joker_colored", suit: null, rank: "joker_colored", isJoker: true },
];

/**
 * The exchange cards every human at the table is shown, that an opponent of
 * `seat` now holds: the loser's former best, which the winner holds and the
 * open phase sends to the whole table; the card the winner gave back, which
 * the loser holds and the settled ceremony shows every seat; and, under the
 * both-jokers exception, both Jokers, which the loser shows and keeps. A
 * one-way exchange gives nothing back, so only the first of these exists.
 * Cards `seat` or its partner holds are left out — its own hand it already
 * reads, and leading under a partner's known card loses to nobody. Nothing
 * here reads a hand: the phase alone names every card returned.
 */
export function knownOpponentExchangeCards(
  exchangePhase: ExchangePhase | undefined,
  seat: number,
  partner: number | undefined
): Card[] {
  if (!exchangePhase) return [];
  const { winnerIdx, loserIdx } = exchangePhase;
  const heldByOpponent = (holder: number) => holder !== seat && holder !== partner;
  if (exchangePhase.kind === "twoJokers") {
    return heldByOpponent(loserIdx) ? [...SHOWN_JOKERS] : [];
  }
  const known: Card[] = [];
  if (heldByOpponent(winnerIdx)) known.push(exchangePhase.cardFromLoser);
  if (exchangePhase.kind === "settled" && exchangePhase.cardToLoser && heldByOpponent(loserIdx)) {
    known.push(exchangePhase.cardToLoser);
  }
  return known;
}

/** Whether leading `play`'s single card loses outright to `known`. */
export function losesLeadToExchangeCard(play: Combination, known: Card): boolean {
  return play.cards.length === 1 && cardStrength(play.cards[0]) < cardStrength(known);
}

// Same tally `outstandingAbove` reads above, at the card's own rank: same
// caution (a suit undealt at two seats reads as "still out"), never the
// reverse.
export function isExchangeCardStillOut(
  card: Card,
  playedRanks: number[],
  hand: Card[]
): boolean {
  return outstandingTally(playedRanks, hand)[cardStrength(card)] > 0;
}

/** Everything a bot may read when choosing a play; `botView` is how production builds one. */
export interface BotView {
  hand: Card[];
  personality?: BotPersonalityId;
  /** Null when leading a new trick. */
  toBeat: Combination | null;
  /** The opening card, only for the seat holding it. */
  mustInclude?: Card;
  opponentHandCounts: number[];
  /** What a seat held at the deal (`dealtHandSize`), the scale for "early in the round". */
  dealtHandSize: number;
  partnerHoldsTop: boolean;
  playedRanks: number[];
  /** Cards the exchange showed the whole table, now held by opponents (`knownOpponentExchangeCards`). */
  knownOpponentCards?: Card[];
}

export function botView(state: GameState, seat: number): BotView {
  const player = state.players[seat];
  const hand = player?.hand ?? [];
  const { toBeat, mustInclude: opening } = tableDemand(state);
  const opponents = opponentsOf(state, seat);
  return {
    hand,
    personality: player?.personality,
    toBeat,
    mustInclude: opening ? hand.find((c) => c.id === opening.id) : undefined,
    opponentHandCounts: opponents.handCounts,
    dealtHandSize: dealtHandSize(state.players.length),
    partnerHoldsTop: opponents.partnerHoldsTop,
    playedRanks: state.playedRanks,
    knownOpponentCards: knownOpponentExchangeCards(state.exchangePhase, seat, partnerSeat(state, seat)),
  };
}

/** The card a bot gives back: the weakest legal choice, undefined when there is nothing to give. */
export function pickGivebackCard(hand: Card[], excludeCardId?: string): Card | undefined {
  return sortHand(getValidGivebackCards(hand, excludeCardId))[0];
}

/**
 * The bot's play, or null to pass. `rng` is a parameter so that
 * personalities can vary their play without making the engine untestable —
 * tests inject a fixed sequence and stay deterministic.
 */
export function botChoosePlay(view: BotView, rng: () => number = Math.random): Combination | null {
  const { hand, toBeat: lastPlayed, mustInclude: requireCard, partnerHoldsTop, playedRanks, knownOpponentCards } = view;
  const isNewTrick = lastPlayed === null;
  const demand: TableDemand = { toBeat: lastPlayed, mustInclude: requireCard ?? null };
  const legalPlays = getAllValidPlays(hand, demand);
  if (legalPlays.length === 0) return null;

  // Universal: if this play empties the hand, always do it. No personality
  // declines to win, so this returns before the knobs are applied.
  const finishingPlays = legalPlays.filter((p) => p.cards.length === hand.length);
  if (finishingPlays.length > 0) {
    return finishingPlays[0];
  }

  const spare = outsideRoyals(hand, isNewTrick && !requireCard ? legalPlays : null);
  const plays = spare === hand ? legalPlays : keepingRoyals(legalPlays, spare, demand);

  const personality = getBotPersonality(view.personality);
  const diff = personality.difficulty;
  const myCards = hand.length;
  const minOpponent = Math.min(...view.opponentHandCounts);

  if (!isNewTrick && minOpponent >= EARLY_ROUND_HAND_SHARE * view.dealtHandSize && plays.every((p) => p.type === "royal_straight")) {
    return null;
  }

  const knownCards = (knownOpponentCards ?? []).filter((card) =>
    isExchangeCardStillOut(card, playedRanks, hand)
  );

  const wholeBombs = diff === "hard" ? keepingBombs(plays, hand, spare, isNewTrick) : plays;
  // Every tier's floor (#907): never lead into a known, still-live loss when
  // a plain lead without that problem is legal; a 2, a Joker or a bomb spent to
  // dodge one costs more than the trick, but for a set or a straight that
  // leaves one play. Not a lone 2 or Joker: held, it answers the next single
  // and goes out. Only bears on a lead: a response is not "leading into" anything.
  const safeLeads =
    knownCards.length > 0 && isNewTrick
      ? wholeBombs.filter((p) => !knownCards.some((card) => losesLeadToExchangeCard(p, card)))
      : [];
  const lastButOne = safeLeads.filter((p) => p.cards.length > 1 && turnsLeft(without(hand, p)) === 1);
  const worthLeading = safeLeads.some((p) => !isPremiumPlay(p)) ? safeLeads : lastButOne;
  const leadPlays = worthLeading.length > 0 ? worthLeading : wholeBombs;

  /**
   * Whether leading this card takes the trick on everything a tally can see:
   * no higher card is outstanding, and no rank is missing all four, so no
   * opponent can be holding a bomb (`docs/GAME-RULES.md` §7.2 — a bomb beats any
   * single, joker included).
   *
   * Singles only. A multi-card shape is also beaten by a higher shape of its
   * own size, which a rank tally cannot rule out.
   *
   * The one thing ranks cannot exclude is a royal straight, which needs five
   * consecutive cards of a single suit and so turns on suits this tally
   * deliberately does not hold. That is the residual risk, and it is a cheap
   * one: it is the strongest hand in the game (§7.4), so drawing one out to
   * answer a single card is a trade worth inducing.
   */
  const takesTheTrick = (play: Combination) =>
    play.cards.length === 1 &&
    outstandingAbove(cardStrength(play.cards[0]), playedRanks, hand) === 0 &&
    !bombPossible(playedRanks, hand);

  // Beating the partner takes the trick off the team that already had it, so
  // no tier answers and no knob contests. Below the finishing branch on
  // purpose: emptying the hand is never contesting anything. A new trick cannot be passed at all.
  if (partnerHoldsTop && !isNewTrick) return null;

  const withPersonality = (choice: Combination | null) =>
    applyPersonality(choice, leadPlays, isNewTrick, personality, rng);

  if (diff === "easy") {
    return withPersonality([...leadPlays].sort(byBombRank)[0]);
  }

  // An opponent on one card can answer a single and nothing else, and wins the moment it does. Above
  // the certain lead, which spends a top single while a set would have been as safe.
  const lastCardDuel = diff === "hard" && view.opponentHandCounts.length === 1 && minOpponent === 1;
  if (lastCardDuel && isNewTrick) {
    const sets = leadPlays.filter((p) => p.cards.length > 1);
    if (sets.length > 0) return sets.sort((a, b) => Number(isBombOrRoyal(a)) - Number(isBombOrRoyal(b)) || byLength(a, b))[0];
    return leadPlays.sort((a, b) => b.strength - a.strength)[0];
  }

  // A lead nothing left can answer takes the trick for free, so holding it back
  // wins nothing and costs the lead. Cheapest such card first — the point is to
  // take the trick, not to spend the best card doing it. Above the knobs
  // deliberately: aggression and unpredictability exist to colour a judgement
  // call, and this is as close to a counted one as the tally gets.
  if (isNewTrick) {
    const certain = leadPlays.filter(takesTheTrick);
    if (certain.length > 0) {
      return certain.sort(byBombRank)[0];
    }
  }

  const bombs = leadPlays.filter(isBombOrRoyal);
  const normal = leadPlays.filter((p) => !isBombOrRoyal(p));

  if (diff === "medium") {
    const pool = normal.length > 0 ? normal : bombs;
    if (isNewTrick && myCards > 8 && normal.length > 0) {
      const multi = normal.filter((p) => p.cards.length >= 2);
      if (multi.length > 0)
        return withPersonality(multi.sort(byLength)[0]);
    }
    return withPersonality(pool.sort(byBombRank)[0]);
  }

  // ── Hard bot ──────────────────────────────────────────────────────────────
  const conservative = normal.filter(
    (p) => !p.cards.some((c) => c.rank === "2" || c.isJoker)
  );
  const withHighCards = normal.filter((p) =>
    p.cards.some((c) => c.rank === "2" || c.isJoker)
  );

  // Emergency: opponent about to finish — use lowest bomb immediately. The one
  // decision no personality softens, or a cautious bot hoards a bomb into a loss.
  if (minOpponent <= 1 && !isNewTrick && bombs.length > 0) {
    return bombs.sort(byBombRank)[0];
  }

  if (isNewTrick) {
    const near3 = leadPlays.filter((p) => p.cards.length >= myCards - 2);
    if (near3.length > 0)
      return withPersonality(near3.sort((a, b) => b.cards.length - a.cards.length)[0]);

    const candidates = conservative.length > 0 ? conservative : normal.length > 0 ? normal : bombs;
    return withPersonality(candidates.sort((a, b) => scorePlayForDump(b) - scorePlayForDump(a))[0]);
  }

  if (lastCardDuel && lastPlayed.type === "single" && normal.length > 0) {
    return normal.sort((a, b) => b.strength - a.strength)[0];
  }

  if (conservative.length > 0) {
    return withPersonality(cheapestForTheHand(conservative, hand));
  }

  if (normal.length === 0 && minOpponent > BOMB_HELD_ABOVE) return null;

  if ((myCards <= 6 || minOpponent <= 3) && withHighCards.length > 0) {
    return withPersonality(withHighCards.sort((a, b) => a.strength - b.strength)[0]);
  }

  if (minOpponent <= 3 && bombs.length > 0) {
    return withPersonality(bombs.sort(byBombRank)[0]);
  }

  return withPersonality(null);
}
