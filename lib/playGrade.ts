// How grand a play is among its own kind, read once for what is seen, heard and felt.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Card, Combination, Suit } from "./game/gameEngine";

/** By its length: 1 of five or six cards, 2 of seven to nine, 3 of ten to thirteen; 0 is no run at all. */
export type RunGrade = 0 | 1 | 2 | 3;

/** How high a play stands in its kind: a run by its length, as its `run`; a card, a pair or three by rank, 1 for the court, 2 for an ace or a 2, 3 for a Joker; 0 is any other. */
export type PlayHeight = 0 | 1 | 2 | 3;

export interface PlayGrade {
  height: PlayHeight;
  run: RunGrade;
  cards: number;
  /** The one suit of a royal straight's cards. */
  suit: Suit | null;
}

const LONG = 7;
const GREAT = 10;
/** The shortest run, and the shortest that sounds the grander of the two landings: a step of the ear's own, past the eye's `GREAT`. */
export const RUN_HEARD = { from: 5, grand: 12 } as const;

export const runGrade = (cards: number): RunGrade => (cards >= GREAT ? 3 : cards >= LONG ? 2 : 1);

const COURT: ReadonlySet<Card["rank"]> = new Set(["J", "Q", "K"]);
const HIGH: ReadonlySet<Card["rank"]> = new Set(["A", "2"]);
const rankHeight = ({ isJoker, rank }: Card): PlayHeight => (isJoker ? 3 : HIGH.has(rank) ? 2 : COURT.has(rank) ? 1 : 0);

export function playGrade({ type, cards }: Pick<Combination, "type" | "cards">): PlayGrade {
  const royal = type === "royal_straight";
  const run = royal || type === "straight" ? runGrade(cards.length) : 0;
  const height = run || type === "bomb" ? run : (Math.max(0, ...cards.map(rankHeight)) as PlayHeight);
  return { height, run, cards: cards.length, suit: royal ? (cards[0]?.suit ?? null) : null };
}

/** Whether its owner had reason to think it would stand: an ace, a two or a Joker, or a run as rare. */
export const isHighPlay = (combo: Pick<Combination, "type" | "cards">): boolean => playGrade(combo).height >= 2;
