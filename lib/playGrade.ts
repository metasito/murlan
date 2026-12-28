// How grand a run of cards is, for what is seen and for what is heard.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import type { Combination, Suit } from "./game/gameEngine";

/** By its length: 1 of five or six cards, 2 of seven to nine, 3 of ten to thirteen; 0 is no run at all. */
export type RunGrade = 0 | 1 | 2 | 3;

export interface PlayGrade {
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

export function playGrade({ type, cards }: Pick<Combination, "type" | "cards">): PlayGrade {
  const royal = type === "royal_straight";
  return { run: royal || type === "straight" ? runGrade(cards.length) : 0, cards: cards.length, suit: royal ? (cards[0]?.suit ?? null) : null };
}
