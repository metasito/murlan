export type Side = "bottom" | "top" | "left" | "right";
type Point = { x: number; y: number };
export interface Laid {
  /** The middle of each seat's ring, and of the viewer's hand as it lies unlifted. */
  seats: Record<Side, Point>;
  pile: Point;
  /** The one light that shines. */
  light: Point;
  /** The seats whose ring says the turn is theirs. */
  lit: string[];
}

/** "To the nearest point." */
export const NEAREST_PT = 0.5;
/** Of the way from a seat to the pile, the furthest in its light may lie; measured 0.03 to 0.23 over both tables. */
const INWARD_MAX = 0.25;
/** Of the window's height, the furthest a side seat's light may lie above or below it; measured 0 and 0.016. */
const ASIDE_MAX = 0.02;

/** What is wrong with where the light lies for `side` on move, or null. */
export function astray({ seats, pile, light, lit }: Laid, side: Side, height: number): string | null {
  const seat = seats[side];
  const across = side === "left" || side === "right";
  const [way, aside] = across ? [(light.x - seat.x) / (pile.x - seat.x), light.y - seat.y] : [(light.y - seat.y) / (pile.y - seat.y), light.x - seat.x];
  const room = across ? height * ASIDE_MAX : NEAREST_PT;
  const said = lit.join() === (side === "bottom" ? "" : side);
  return said && way > 0 && way <= INWARD_MAX && Math.abs(aside) <= room
    ? null
    : `the ${side} seat is on move; lit: "${lit}", its light ${way.toFixed(3)} of the way to the pile and ${aside.toFixed(1)} pt aside of ${room.toFixed(1)}`;
}
