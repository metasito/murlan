/**
 * The counted table budgets (`tests/e2e/helpers/skiaPerfBudgets.ts`, ADR-0018)
 * expressed as a frame-time budget, so a budget that no longer fits a 60 Hz
 * frame fails in CI instead of only on a phone.
 *
 * This is an allocation, not a measurement: nobody timed a style write on a
 * mid-range Android, and ADR-0018's reasons against gating wall time on a
 * shared runner still hold. Each counted category is allotted a slice of the
 * frame, and the slice divided by the category's counted budget when this was
 * written is its modelled cost per unit — pinned here, so raising a counted
 * ceiling does not quietly raise the modelled cost with it: work at a raised
 * ceiling models over the frame and fails, which is the conversation a change
 * to a budget (rule 52) must have before these unit costs move. The slices sum to the
 * counted-work share of the frame, leaving the rest for what the counters do
 * not see (game logic, compositing, input). A category may trade against
 * another only inside that share: the total is what is held.
 *
 * Resident counts (`domNodes`, `transformed`) are not per-frame work and are
 * not converted; the counted gate still holds them. Device frame times come
 * from the bench and `scripts/bench/perf-from-bench.mjs`, never from this model.
 */

/** One frame of the `iphone-60` / `android-mid` rows. */
export const FRAME_MS_60HZ = 1000 / 60;

/** The share of that frame the counted work may spend; the rest is uncounted. */
export const COUNTED_WORK_MS = 10;

/**
 * Milliseconds allotted per category through the turn window. Style writes
 * take the largest slice because they are the category that forces style
 * recalculation on the main thread; readbacks the smallest because the budget
 * already holds them near zero and one more should hurt.
 */
export const SLICES_MS = Object.freeze({
  styleWrites: 4,
  canvas2dDraws: 3,
  glDrawsPerFrame: 2,
  offscreenDraws: 0.5,
  readPixels: 0.5,
});

/** The turn window's counted budgets the slices were divided by (ADR-0025's set). */
const DERIVATION_BUDGET = Object.freeze({
  styleWrites: 2843,
  canvas2dDraws: 7067,
  glDrawsPerFrame: 7.7,
  offscreenDraws: 10,
  readPixels: 6,
});

/** Modelled milliseconds per counted unit, pinned at derivation. */
export const UNIT_MS = Object.freeze(
  Object.fromEntries(Object.keys(SLICES_MS).map((c) => [c, SLICES_MS[c] / DERIVATION_BUDGET[c]])),
);

const CATEGORIES = Object.keys(SLICES_MS);

/**
 * @typedef {'styleWrites' | 'canvas2dDraws' | 'glDrawsPerFrame' | 'offscreenDraws' | 'readPixels'} FrameCategory
 * @typedef {Partial<Record<FrameCategory, number>>} FrameCounts
 */

/**
 * Modelled counted-work milliseconds per frame for one window's counts. A
 * category whose budget in this window is zero (the settled table draws and
 * writes nothing) spends more than the whole counted share on its first unit
 * of work, so any work at rest fails here as it fails the counted gate.
 *
 * @param {FrameCounts} counts
 * @param {FrameCounts} budget
 * @returns {{ total: number, perCategory: Record<FrameCategory, number> }}
 */
export function modeledFrameMs(counts, budget) {
  const perCategory = /** @type {Record<FrameCategory, number>} */ ({});
  let total = 0;
  for (const category of CATEGORIES) {
    const count = counts[category] ?? 0;
    const ms =
      count === 0 ? 0 : (budget[category] ?? 0) === 0 ? COUNTED_WORK_MS + UNIT_MS[category] * count : UNIT_MS[category] * count;
    perCategory[category] = ms;
    total += ms;
  }
  return { total, perCategory };
}

/**
 * Whether one window's counts fit the counted-work share of a 60 Hz frame.
 *
 * @param {FrameCounts} counts
 * @param {FrameCounts} budget
 */
export function frameBudgetVerdict(counts, budget) {
  const { total, perCategory } = modeledFrameMs(counts, budget);
  return {
    pass: total <= COUNTED_WORK_MS,
    modeledMs: total,
    budgetMs: COUNTED_WORK_MS,
    frameMs: FRAME_MS_60HZ,
    perCategory,
  };
}
