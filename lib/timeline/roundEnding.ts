// A round's ending on the table (#1266): when the score pill opens, counts each gain in,
// re-ranks and closes, and when the next deal comes, all from one clock — the ms since the
// landing that ended the round, or ROUND_IDLE with no ending running.
//
// Free of runtime `@/` imports, so `node --test` can load it — docs/agents/checks.md,
// "Node's TypeScript loader".
import { RoundEnding as M } from "../tokens.ts";
import { ROUND_RESULT_HOLD_MS } from "../game/turnSchedule.ts";

export const ROUND_IDLE = -1;

/** When each player's points count in, one after another in finishing order. */
export interface CountSteps {
  gain: number;
  gainStep: number;
  countFor: number;
}

export interface EndingSteps extends CountSteps {
  open: number;
  openFor: number;
  popFor: number;
  rerank: number;
  rerankFor: number;
  close: number;
  closeFor: number;
  glowFor: number;
}

export const ROUND_STEPS: EndingSteps = M;

export interface RoundOnsets {
  /** When the pill is open; under reduced motion it is open at the landing. */
  open: number;
  /** One per row, in finishing order. */
  gains: number[];
  rerank: number;
  close: number;
  /** The pill is closed on the new standings: where a tap or reduced motion jumps to. */
  settled: number;
  pileFade: number;
  deal: number;
  glowEnd: number;
}

export function roundEndingOnsets(rows: number, reduceMotion = false): RoundOnsets {
  const settled = M.close + M.closeFor;
  return {
    open: reduceMotion ? 0 : M.open,
    gains: Array.from({ length: rows }, (_, i) => M.gain + i * M.gainStep),
    rerank: M.rerank,
    close: M.close,
    settled,
    pileFade: M.deal - M.pileFadeFor,
    deal: M.deal,
    glowEnd: settled + M.glowFor,
  };
}

/** When an offline table deals the next round untouched, in ms from the landing that ended the last: the hold, from when the result is open. */
export function roundResultDealMs(reduceMotion: boolean): number {
  return roundEndingOnsets(0, reduceMotion).open + ROUND_RESULT_HOLD_MS;
}

export function clamp01(k: number): number {
  "worklet";
  return Math.min(1, Math.max(0, k));
}
function backOut(k: number): number {
  "worklet";
  return k <= 0 ? 0 : 1 + 2.70158 * Math.pow(k - 1, 3) + 1.70158 * Math.pow(k - 1, 2);
}
export function easeOut(k: number): number {
  "worklet";
  return 1 - Math.pow(1 - k, 3);
}
export function easeInOut(k: number): number {
  "worklet";
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

/** How far open the ending holds the pill; back-out overshoots 1. */
export function roundOpen(e: number, s: EndingSteps): number {
  "worklet";
  if (e < s.open || e >= s.close + s.closeFor) return 0;
  if (e < s.close) return backOut(clamp01((e - s.open) / s.openFor));
  return 1 - easeOut(clamp01((e - s.close) / s.closeFor));
}

/** The row's "+gain", 0 to 1 with a back-out; shown only while the pill is up. */
export function roundRowPop(e: number, order: number, s: EndingSteps): number {
  "worklet";
  if (e < 0 || e >= s.close + s.closeFor) return 0;
  return backOut(clamp01((e - (s.gain + order * s.gainStep)) / s.popFor));
}

/** How far the row's total has counted from before the round to after it. */
export function roundRowCount(e: number, order: number, s: CountSteps): number {
  "worklet";
  if (e < 0) return 1;
  return easeOut(clamp01((e - (s.gain + order * s.gainStep)) / s.countFor));
}

/** The row's total as it stands at `e`, whole points. */
export function roundRowTotal(e: number, row: { before: number; total: number; order: number }, s: CountSteps): number {
  "worklet";
  return Math.round(row.before + (row.total - row.before) * roundRowCount(e, row.order, s));
}

/** From the order before the round (0) to the order after it (1). */
export function roundRerank(e: number, s: EndingSteps): number {
  "worklet";
  if (e < 0) return 1;
  return easeInOut(clamp01((e - s.rerank) / s.rerankFor));
}

/** The held pill's vote, in once the re-rank has played and the pill is still fully open. */
export function roundVoteShown(e: number): number {
  "worklet";
  const from = M.rerank + M.rerankFor;
  return clamp01((e - from) / (M.close - from));
}

/** The viewer's result, in as the standings open; it stays until the table leaves the ending. */
export function roundNoteShown(e: number): number {
  "worklet";
  return easeOut(clamp01((e - M.open) / M.openFor));
}

/** A medal's shine as its seat's gain counts in, 0 and 1 both at rest. */
export function roundMedalBeat(e: number, order: number): number {
  "worklet";
  return clamp01((e - (M.gain + order * M.gainStep)) / M.countFor);
}

const STRIKE_SHARE = 0.55;

/** A medal's size as it is struck: past its place and back, over the first share of its entrance. */
export function medalEntrance(k: number): number {
  "worklet";
  return backOut(clamp01(k / STRIKE_SHARE));
}

/** Where the light stands across a medal, over the rest of its entrance or its beat. */
export function medalSheen(k: number): number {
  "worklet";
  return easeInOut(clamp01((k - STRIKE_SHARE / 2) / (1 - STRIKE_SHARE / 2)));
}

const MEDAL_PULSE = 0.18;

export function medalPulse(k: number): number {
  "worklet";
  return 1 + MEDAL_PULSE * Math.sin(Math.PI * clamp01(k / STRIKE_SHARE));
}

export function roundGlow(e: number, changed: boolean, s: EndingSteps): number {
  "worklet";
  const settled = s.close + s.closeFor;
  if (!changed || e < settled) return 0;
  return 1 - clamp01((e - settled) / s.glowFor);
}
