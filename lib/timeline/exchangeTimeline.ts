// The server imports this: relative `.ts` imports only (tests/tooling/libGameBoundary.test.ts) —
// docs/agents/checks.md, "Node's TypeScript loader".
import { Hold, Motion } from "../tokens.ts";
import { DEAL_GATE_OFFSET_MS, dealEndMs } from "./dealTimeline.ts";
import { clamp01, mix, smooth } from "./easing.ts";

interface Point { x: number; y: number; rot: number }
interface From extends Point { scale: number }
/** `up`: how far off the cloth it is, 1 at the top of its way. */
export interface ExchangePose extends From { visible: boolean; face: boolean; flip: number; up: number }
export interface LegPoints { from: From; fromFace: boolean; rest: From; to: From; toFace: boolean }
/** Where a leg is, from its first visible frame (`flying`) to its landing. */
export type LegStage = "waiting" | "flying" | "rest" | "tuck" | "landed";
/** Offsets from a leg's first visible frame: at rest on the pile, leaving it, landed. */
export interface LegTimes { rest: number; tuck: number; end: number }

const X = Motion.exchange;
/** How far a card's way bows to its left, as a share of its length: what comes back goes round the other side. A bow that would dip towards the viewer is the lower one. */
const BOW = { up: 0.14, down: 0.08 };
/** The bow is over early, so that a card comes to the pile, and leaves it, clear of the hand held above it. */
const EARLY = 0.75;
/** How far a card drifts over the pile while it is read, how it leans and how much larger it is at the top of its way, how high it hovers, and how fast one leaves the viewer's own hand, where it stood lifted. */
const AIR = { drift: 3, lean: 7, swell: 0.1, hover: 0.45, leaves: 1.5 };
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

/** From 0 to 1, starting `slope` times as fast as the way is long and coming to rest. */
const goes = (k: number, slope = 0) => {
  "worklet";
  return smooth(k) + slope * k * (1 - k) ** 2;
};

/** Between two places `along` the way (0 to 1), bowed the most where `turned` is half. */
function bowed(a: From, b: From, along: number, turned: number) {
  "worklet";
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const swing = Math.sin(Math.PI * turned) ** 2;
  const by = swing * (dx >= 0 ? BOW.up : BOW.down);
  return {
    x: mix(a.x, b.x, along) + dy * by,
    y: mix(a.y, b.y, along) - dx * by,
    rot: mix(a.rot, b.rot, along) + swing * AIR.lean * Math.sign(dx),
    swell: 1 + AIR.swell * swing,
  };
}

/** The card `t` ms after its leg's first visible frame: out of one hand turning face up, round over the pile where it is read, and round into the other. */
export function legPose(t: number, p: LegPoints, reduced = false): ExchangePose {
  "worklet";
  const times = legTimes(reduced);
  if (t < 0) return { ...p.from, visible: false, face: p.fromFace, flip: 1, up: 0 };
  if (t >= times.end) return { ...p.to, visible: false, face: p.toFace, flip: 1, up: 0 };
  const { from, rest, to } = p;
  const held = { ...rest, visible: true, face: true, flip: 1, up: AIR.hover };
  if (reduced) return held;
  const way = Math.hypot(to.x - from.x, to.y - from.y);
  const drift = way > 0 ? AIR.drift / way : 0;
  const [dx, dy] = [(to.x - from.x) * drift, (to.y - from.y) * drift];
  const reads = { ...rest, x: rest.x - dx, y: rest.y - dy };
  const leaves = { ...rest, x: rest.x + dx, y: rest.y + dy };
  if (t < times.rest) {
    const k = t / times.rest;
    const { swell, ...at } = bowed(from, reads, goes(k, p.fromFace ? AIR.leaves : 0), k ** EARLY);
    const lifted = clamp01(t / X.lift);
    return {
      ...at,
      scale: mix(from.scale, rest.scale, smooth(k / 0.6)) * swell,
      visible: true,
      face: p.fromFace || lifted >= 0.5,
      flip: p.fromFace ? 1 : turn(lifted),
      up: mix(smooth(k * 3), AIR.hover, smooth((k - 0.5) * 2)),
    };
  }
  if (t < times.tuck) {
    const k = (t - times.rest) / (times.tuck - times.rest);
    return { ...held, x: mix(reads.x, leaves.x, k), y: mix(reads.y, leaves.y, k) };
  }
  const k = (t - times.tuck) / X.tuck;
  const { swell, ...at } = bowed(leaves, to, goes(k), 1 - (1 - k) ** EARLY);
  return {
    ...at,
    scale: mix(rest.scale, to.scale, smooth(k)) * swell,
    visible: true,
    face: p.toFace || k < 0.5,
    flip: p.toFace ? 1 : turn(k),
    up: AIR.hover * swell * (1 - smooth(k)),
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
