import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARD_ACTIONS_AT, PILL_ROW, pillAround, pillFit, pricedWords, scorePillBox, scorePillFades, scorePillFloor, scorePillHeader, scorePillHitBox, scorePillLift, scorePillRow } from "../../components/table/scorePillModel.ts";
import { TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { translate, type TranslationKey } from "../../shared/i18n.ts";

// The Lantern Table's own frame: `RIGHT = 846.2`, `y = 13.4`, `BOARD = {x:237, y:72}` at 874 × 402.
const MOCKUP = { right: 846.2, top: 13.4, restH: 23.7, restW: 124, centreX: 457, unit: 1, rows: 4, fit: 1 };

const close = <T extends object>(actual: T, expected: Partial<Record<keyof T, number>>) => {
  for (const [k, v] of Object.entries(expected) as [keyof T, number][]) {
    const got = actual[k] as number;
    assert.ok(Math.abs(got - v) < 1e-6, `${String(k)}: ${got} against ${v}`);
  }
};

test("the box follows renderScore's lerps between the pill, the panel and the board", () => {
  close(scorePillBox(0, 0, MOCKUP), { x: 722.2, y: 13.4, w: 124, h: 23.7, radius: 11.85 });
  close(scorePillBox(0.5, 0, MOCKUP), { x: 666.2, y: 13.4, w: 180, h: 75.85, radius: 11.925 });
  close(scorePillBox(1, 0, MOCKUP), { x: 610.2, y: 13.4, w: 236, h: 128, radius: 12 });
  close(scorePillBox(1.1, 0, MOCKUP), { w: 247.2, radius: 12 });
  close(scorePillBox(1, 0.5, MOCKUP), { x: 423.6, y: 42.7, w: 338, h: 190, radius: 14 });
  close(scorePillBox(1, 1, MOCKUP), { x: 237, y: 72, w: 440, h: 252, radius: 16 });
});

test("the pill keeps the mockup's width around words that fit, and grows leftward around words that do not", () => {
  assert.equal(pillAround(MOCKUP, {}), MOCKUP);
  assert.equal(pillAround(MOCKUP, { you: 11, total: 24, place: 17 }), MOCKUP);
  for (const unit of [0.8, 1, 2]) {
    const words = { you: 23 * unit, total: 36 * unit, place: 25 * unit };
    const grown = pillAround({ ...MOCKUP, unit }, words);
    // Padding, icon, words, hairline, chevron and the five gaps between them, inside the plate's border.
    const row = (2 * 10 + 11 + 23 + 36 + 25 + 7 + 5 * 6) * unit + 1 + 2;
    const box = scorePillBox(0, 0, grown);
    assert.ok(box.w >= row && box.w < row + 2, `unit ${unit}: ${box.w} around a row of ${row}`);
    close({ right: box.x + box.w }, { right: MOCKUP.right });
    close(scorePillHitBox(0, 0, grown, 44), { x: box.x, w: box.w });
    close(scorePillBox(1, 0, grown), scorePillBox(1, 0, { ...MOCKUP, unit }));
  }
  assert.ok(pillAround(MOCKUP, { title: 90 }).restW > 124, "the title alone");
});

test("the words are priced as the table's text grows them: with the OS setting up to the table's cap, and the title where the viewer holds no seat", () => {
  const t = (key: TranslationKey) => translate("en", key);
  const at = (os?: number) => pricedWords(1, "en", t, { total: 100, target: 101, place: "2nd" }, os);
  const [plain, capped] = [at(), at(TABLE_FONT_SCALE_MAX)];
  close(capped, { you: plain.you! * TABLE_FONT_SCALE_MAX, total: plain.total! * TABLE_FONT_SCALE_MAX });
  assert.deepEqual(at(3), capped);
  assert.ok(pillAround(MOCKUP, plain).restW > 124 && pillAround(MOCKUP, capped).restW > pillAround(MOCKUP, plain).restW);
  assert.deepEqual(Object.keys(pricedWords(1, "en", t, null)), ["title"]);
});

test("the score's digits are priced at the one width they are drawn at, so a point won never moves the pill", () => {
  const t = (key: TranslationKey) => translate("en", key);
  const total = (score: number) => pricedWords(1, "en", t, { total: score, target: 21, place: "2nd" }).total!;
  close({ total: total(11) }, { total: total(20) });
});

test("the press target is 44 pt tall around the pill at rest, and the panel itself when open", () => {
  close(scorePillHitBox(0, 0, MOCKUP, 44), { x: 722.2, y: 3.25, w: 124, h: 44 });
  close(scorePillHitBox(1, 0, MOCKUP, 44), { x: 610.2, y: 3.25, w: 236, h: 138.15 });
});

test("the chip fades out in the first third of the open, the panel in from .3 to .8", () => {
  close(scorePillFades(0.2, 0), { chip: 0.4, panel: 0 });
  close(scorePillFades(0.55, 0), { chip: 0, panel: 0.5 });
  close(scorePillFades(0, 0.1), { chip: 0, panel: 1 });
});

test("the board floor covers the plate wherever the panel or the board is drawn", () => {
  assert.equal(scorePillFloor(0, 0), 0);
  assert.equal(scorePillFloor(0.2, 0), 0);
  close({ v: scorePillFloor(0.55, 0) }, { v: 0.5 });
  assert.equal(scorePillFloor(1, 0), 1);
  assert.equal(scorePillFloor(0, 0.3), 1);
});

test("the board's buttons start at the board rows' left edge", () => {
  assert.equal(BOARD_ACTIONS_AT.x, scorePillRow(0, 1, 1, 1).x);
});

test("a row stands at its place, and moves and grows toward the board", () => {
  close(scorePillRow(2, 0, 1, 1), { x: 8, y: 74, scale: 1 });
  close(scorePillRow(2, 1, 1, 1), { x: 162, y: 122, scale: 1.2 });
  close(scorePillRow(1, 0, 2, 1), { x: 16, y: 100, scale: 1 });
  close(scorePillHeader(0, 1, 1), { x: 12, y: 8 });
  close(scorePillHeader(1, 1, 1), { x: 164, y: 18 });
});

test("the shadow lifts with whichever of open and board is further along", () => {
  assert.equal(scorePillLift(0, 0), 0);
  assert.equal(scorePillLift(0.5, 1), 1);
  assert.equal(scorePillLift(1.1, 0), 1);
});

test("the open panel is as tall as its rows: two teams take half the standings of four seats", () => {
  close(scorePillBox(1, 0, MOCKUP), { h: 128 });
  close(scorePillBox(1, 0, { ...MOCKUP, rows: 2 }), { h: 80 });
  close(scorePillBox(1, 0, { ...MOCKUP, rows: 3 }), { h: 104 });
});

test("the panel keeps the pill's right edge and top at every stage of the opening, its overshoot too, at any rows and fit", () => {
  for (const [rows, fit] of [[2, 1], [4, 1], [4, 0.7]]) {
    for (const open of [0, 0.25, 0.5, 1, 1.1]) {
      const box = scorePillBox(open, 0, { ...MOCKUP, rows, fit });
      close({ right: box.x + box.w, top: box.y }, { right: MOCKUP.right, top: MOCKUP.top });
    }
  }
});

test("beside a turn chip with room to spare the panel is full size, and past it the whole panel is drawn smaller", () => {
  assert.equal(pillFit(MOCKUP, { left: 380, w: 154 }), 1);
  const fit = pillFit(MOCKUP, { left: 500, w: 154 });
  assert.ok(fit < 1 && scorePillBox(1.1, 0, { ...MOCKUP, fit }).x > 654);
  const wide = { ...MOCKUP, restW: 157 };
  const overshot = scorePillBox(1.1, 0, { ...wide, fit: pillFit(wide, { left: 500, w: 154 }) });
  close({ air: overshot.x - 654 }, { air: 6 });
  close(scorePillBox(1, 0, { ...MOCKUP, fit }), { w: 236 * fit, h: 128 * fit });
  close(scorePillRow(3, 0, 1, fit), { x: 8 * fit, y: 98 * fit, scale: fit });
  close(scorePillRow(3, 1, 1, fit), { x: 162, y: 160, scale: 1.2 });
  close(scorePillHeader(0, 1, fit), { x: 12 * fit, y: 8 * fit, scale: fit });
});

test("the header's rule ends as far inside the rows' right edge as it starts inside their left, at every stage, fit and unit", () => {
  for (const unit of [1, 2]) {
    for (const fit of [1, 0.7]) {
      for (const board of [0, 0.5, 1]) {
        const row = scorePillRow(0, board, unit, fit);
        const head = scorePillHeader(board, unit, fit);
        const rowRight = row.x + PILL_ROW.w * unit * row.scale;
        const headRight = head.x + head.w * head.scale;
        close({ gap: rowRight - headRight }, { gap: head.x - row.x });
      }
    }
  }
});
