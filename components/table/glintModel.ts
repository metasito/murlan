import { Motion } from "../../lib/tokens.ts";

/** How long the light is on its way over `n` cards: it goes from one to the next at much the same pace in any hand. */
export function glintMs(n: number): number {
  "worklet";
  const { one, card, most } = Motion.handGlint;
  return Math.min(most, one + (Math.max(1, n) - 1) * card);
}

/** In cards: how far ahead of the light a card begins to catch it on the edges it comes to, how far behind it lets go, and how much later the far edges do. */
const EDGE = { before: 1.7, after: 1.9, lags: 1.2, sinks: 2.6 };
/** The light starts and ends its way so far off the hand's ends that every card is dark at both. */
const OFF = { before: EDGE.before + EDGE.lags / 2 + 0.05, after: EDGE.sinks + EDGE.lags / 2 + 0.05 };

function caught(past: number, before: number, after: number): number {
  "worklet";
  if (past <= -before || past >= after) return 0;
  const c = Math.cos(((past / (past < 0 ? before : after)) * Math.PI) / 2);
  return c * c;
}

/** How brightly card `i` of `n` mirrors the light `t` of its way over the hand, 0 to 1, along its marks' left edges and their right ones. */
export function glintOn(i: number, n: number, t: number, fromRight: boolean): { left: number; right: number } {
  "worklet";
  const past = t * (n - 1 + OFF.before + OFF.after) - OFF.before - (fromRight ? n - 1 - i : i);
  const near = caught(past + EDGE.lags / 2, EDGE.before, EDGE.after);
  const far = caught(past - EDGE.lags / 2, EDGE.before, EDGE.sinks);
  return fromRight ? { left: far, right: near } : { left: near, right: far };
}
