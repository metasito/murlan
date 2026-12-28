// The server imports this: relative `.ts` imports only (tests/tooling/libGameBoundary.test.ts) —
// docs/agents/checks.md, "Node's TypeScript loader".
import { Hold, Motion } from "../tokens.ts";
import { DEAL_GATE_OFFSET_MS, dealEndMs } from "./dealTimeline.ts";
import { clamp01, eased, mix } from "./easing.ts";

interface Point { x: number; y: number; rot: number }
interface From extends Point { scale: number }
export interface ExchangePose extends From { visible: boolean; face: boolean; flip: number }
export interface LegPoints { from: From; fromFace: boolean; rest: From; to: From; toFace: boolean }
/** Where a leg is, from its first visible frame (`flying`) to its landing. */
export type LegStage = "waiting" | "flying" | "rest" | "tuck" | "landed";
/** Offsets from a leg's first visible frame: at rest on the pile, leaving it, landed. */
export interface LegTimes { rest: number; tuck: number; end: number }

const X = Motion.exchange;
/** A card goes aside first and up or down after, so that it passes under what stands at either side of its place: the shares of the way each takes. */
const ASIDE = 0.55;
const UP_FROM = 0.3;
const turn = (k: number) => {
  "worklet";
  return Math.max(0.02, Math.abs(Math.cos(Math.PI * clamp01(k))));
};

export const LEG: LegTimes = { rest: X.lift + X.fly, tuck: X.lift + X.fly + Hold.reveal, end: X.lift + X.fly + Hold.reveal + X.tuck };
/** Reduced motion keeps the rest, which is reading, and drops the travel either side of it. */
export const REDUCED_LEG: LegTimes = { rest: 0, tuck: Hold.reveal, end: Hold.reveal };
/** From the deal's end to the receive landing, and from the choice to the last a give may land at. */
const RECEIVE_MS = X.beat + LEG.end;
export const GIVE_MS = X.giveWait + LEG.end;

export function legTimes(reduced: boolean): LegTimes {
  "worklet";
  return reduced ? REDUCED_LEG : LEG;
}

/** The pile's centre, where an exchanged card rests face up at a played card's size; `dx` lays the two Jokers side by side. */
export function restPoint(dx = 0): From {
  "worklet";
  return { x: dx, y: 0, rot: dx / 9, scale: 1 };
}

export function legStage(t: number, times: LegTimes): LegStage {
  "worklet";
  if (t < 0) return "waiting";
  if (t < times.rest) return "flying";
  if (t < times.tuck) return "rest";
  if (t < times.end) return "tuck";
  return "landed";
}

/** The card `t` ms after its leg's first visible frame (tests/e2e/fixtures/exchange-legs, `legRun`). */
export function legPose(t: number, p: LegPoints, reduced = false): ExchangePose {
  "worklet";
  const times = legTimes(reduced);
  if (t < 0) return { ...p.from, visible: false, face: p.fromFace, flip: 1 };
  if (t >= times.end) return { ...p.to, visible: false, face: p.toFace, flip: 1 };
  const { from, rest, to } = p;
  // One out of the viewer's own hand is lifted and face up already: standing there to grow, it would read as one that stays.
  const still = p.fromFace ? 0 : X.lift;
  if (t >= times.rest && t < times.tuck) return { ...rest, visible: true, face: true, flip: 1 };
  const lifted = clamp01(t / X.lift);
  if (t < still) return { ...from, scale: mix(from.scale, rest.scale, eased(lifted, "out")), visible: true, face: lifted >= 0.5, flip: turn(lifted) };
  if (t < times.rest) {
    const k = (t - still) / (times.rest - still);
    const e = eased(clamp01(k / ASIDE), "out");
    return {
      x: mix(from.x, rest.x, e),
      y: mix(from.y, rest.y, eased(clamp01((k - UP_FROM) / (1 - UP_FROM)), "inOut")),
      rot: mix(from.rot, rest.rot, e),
      scale: mix(from.scale, rest.scale, eased(lifted, "out")),
      visible: true,
      face: true,
      flip: 1,
    };
  }
  const k = (t - times.tuck) / X.tuck;
  const e = eased(clamp01(k / ASIDE), "out");
  const down = eased(k, "inOut");
  return {
    x: mix(rest.x, to.x, e),
    y: mix(rest.y, to.y, down),
    rot: mix(rest.rot, to.rot, e),
    scale: mix(rest.scale, to.scale, down),
    visible: true,
    face: p.toFace || k < 0.5,
    flip: p.toFace ? 1 : turn(k),
  };
}

/** When the choice opens, on the exchange's clock: the receive landed and read. */
export function choiceOpensAt(reduced: boolean): number {
  "worklet";
  return X.beat + legTimes(reduced).end + X.read;
}

/** When the receive and the give first show, on the exchange's clock; `choice` is when the choice was seen, null before it. */
export function legShows(choice: number | null, reduced: boolean): [number, number] {
  "worklet";
  return [X.beat, choice === null ? Infinity : Math.max(choice, choiceOpensAt(reduced))];
}

/** When the ceremony closes: its last leg landed and read. */
export function ceremonyEndsAt(shows: readonly number[], reduced: boolean, jokers: boolean): number {
  "worklet";
  return shows[jokers ? 0 : 1] + legTimes(reduced).end + X.read;
}

/** When a one-way exchange closes: where the choice would have opened, and a beat for the pills to say there is nothing to give back. */
export function oneWayEndsAt(reduced: boolean): number {
  "worklet";
  return choiceOpensAt(reduced) + Hold.reveal;
}

/** From the deal's state to the give's earliest arming, counting the table's entry beat: a standing table, dealing at once, opens up to that beat earlier. */
export function exchangeGiveDelayMs(counts: readonly number[]): number {
  return dealEndMs(counts, DEAL_GATE_OFFSET_MS) + RECEIVE_MS + X.read;
}

/**
 * How long the server holds the table for the ceremony, from the choice; for both Jokers, from the deal's end. The give leaves
 * on the choice as each client hears of it, a trip later, so the server waits `giveWait` longer than the cards take: long
 * enough, too, for the resend a client that never acknowledged the choice is owed (tests/server/exchangeVisibility.test.ts).
 */
export function exchangeAnnounceMs(jokers: boolean): number {
  return (jokers ? X.beat : X.giveWait) + LEG.end + X.read;
}
