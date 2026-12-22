import { getStraightFaceValue, STRAIGHT_MAX_LEN, STRAIGHT_MIN_LEN } from "./gameEngine.ts";
import type { Card } from "./gameEngine.ts";

const ACE_LOW = 1;
const ACE_HIGH = 14;

/** The fewest plays that empty `hand` if nobody interferes: a play per rank, fewer where a straight clears several at once. */
export function turnsLeft(hand: Card[]): number {
  const faces = new Array<number>(ACE_HIGH + 1).fill(0);
  let jokers = 0;
  for (const card of hand) {
    const face = getStraightFaceValue(card.rank, true);
    if (face === null) jokers++;
    else faces[face]++;
  }
  return jokers + playsToClear(faces, ACE_LOW);
}

/** `from` keeps two straights from being tried in both orders. */
function playsToClear(faces: number[], from: number): number {
  const at = (face: number) => (face === ACE_LOW ? ACE_HIGH : face);
  let best = faces.filter((n) => n > 0).length;
  if (best < STRAIGHT_MIN_LEN) return best;
  for (let low = from; low <= ACE_HIGH - STRAIGHT_MIN_LEN + 1; low++) {
    const rest = [...faces];
    let cleared = 0;
    for (let high = low; high <= ACE_HIGH && high - low < STRAIGHT_MAX_LEN; high++) {
      if (faces[at(high)] === 0) break;
      if (--rest[at(high)] === 0) cleared++;
      if (high - low + 1 >= STRAIGHT_MIN_LEN && cleared > 1) best = Math.min(best, 1 + playsToClear(rest, low));
    }
  }
  return best;
}
