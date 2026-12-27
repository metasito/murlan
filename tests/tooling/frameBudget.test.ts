// tests/tooling/frameBudget.test.ts — the counted budgets, held to a frame.
//
// ADR-0018 gates counts, not wall time, and that stands. What it could not
// catch is the budgets themselves creeping past what a 60 Hz frame can spend:
// each counted ceiling is judged alone, in its own target PR. This converts
// the counts to modelled milliseconds (scripts/lib/frameBudget.mjs — an
// allocation, not a device measurement) and holds the total, so a ceiling
// raised past the frame fails here even though no count broke its own budget.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { BUDGETS } from "../e2e/helpers/skiaPerfBudgets.ts";
import {
  COUNTED_WORK_MS,
  FRAME_MS_60HZ,
  SLICES_MS,
  frameBudgetVerdict,
  modeledFrameMs,
} from "../../scripts/lib/frameBudget.mjs";

describe("the modelled frame budget", () => {
  test("the slices are the counted share of a 60 Hz frame, no more", () => {
    const slices = Object.values(SLICES_MS).reduce((a, b) => a + b, 0);
    assert.equal(slices, COUNTED_WORK_MS);
    assert.ok(COUNTED_WORK_MS < FRAME_MS_60HZ, "uncounted work keeps the rest of the frame");
  });

  test("both windows at their counted budgets fit the frame", () => {
    for (const [window, budget] of Object.entries(BUDGETS)) {
      const verdict = frameBudgetVerdict(budget, budget);
      assert.equal(verdict.pass, true, `${window}: ${verdict.modeledMs} ms modelled`);
      assert.ok(verdict.modeledMs <= COUNTED_WORK_MS, window);
    }
    // The turn at budget spends the whole counted share; rest spends nothing.
    assert.ok(Math.abs(modeledFrameMs(BUDGETS.turn, BUDGETS.turn).total - COUNTED_WORK_MS) < 1e-9);
    assert.equal(modeledFrameMs(BUDGETS.rest, BUDGETS.rest).total, 0);
  });

  test("work past a counted budget fails in milliseconds, planted", () => {
    const planted = { ...BUDGETS.turn, styleWrites: BUDGETS.turn.styleWrites * 2 };
    const verdict = frameBudgetVerdict(planted, BUDGETS.turn);
    assert.equal(verdict.pass, false);
    assert.ok(Math.abs(verdict.perCategory.styleWrites - SLICES_MS.styleWrites * 2) < 1e-9);
    assert.ok(verdict.modeledMs > COUNTED_WORK_MS);
  });

  test("a trade inside the share passes; the same trade past it fails", () => {
    const traded = {
      ...BUDGETS.turn,
      styleWrites: BUDGETS.turn.styleWrites / 2,
      canvas2dDraws: BUDGETS.turn.canvas2dDraws * 1.5,
    };
    assert.equal(frameBudgetVerdict(traded, BUDGETS.turn).pass, true);
    const over = { ...traded, canvas2dDraws: BUDGETS.turn.canvas2dDraws * 3 };
    assert.equal(frameBudgetVerdict(over, BUDGETS.turn).pass, false);
  });

  test("any work in the settled window fails, as the counted gate holds it", () => {
    for (const category of Object.keys(SLICES_MS)) {
      const counts = { ...BUDGETS.rest, [category]: 1 };
      assert.equal(frameBudgetVerdict(counts, BUDGETS.rest).pass, false, category);
    }
  });
});
