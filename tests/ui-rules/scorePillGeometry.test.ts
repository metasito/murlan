import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARD_ACTIONS_AT, PILL_BORDER, PILL_FACE, PILL_ROW, REST_W, pillAround, pillFit, pricedWords, scorePillBox, scorePillFades, scorePillFloor, scorePillHeader, scorePillHitBox, scorePillLift, scorePillRow } from "../../components/table/scorePillModel.ts";
import { TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { SUPPORTED_LOCALES, translate } from "../../shared/i18n.ts";

// The Lantern Table's own frame: `RIGHT = 846.2`, `y = 13.4`, `BOARD = {x:237, y:72}` at 874 × 402.
const MOCKUP = { right: 846.2, top: 13.4, restH: 23.7, restW: 124, centreX: 457, unit: 1, rows: 4, fit: 1, scale: 1, brief: false };
const says = (total: number, target = 21) => ({ place: translate("en", "scorePill.place", { position: "2nd" }), total, of: translate("en", "scorePill.of", { target }) });

const close = <T extends object>(actual: T, expected: Partial<Record<keyof T, number>>) => {
  for (const [k, v] of Object.entries(expected) as [keyof T, number][]) {
    const got = actual[k] as number;
    assert.ok(Math.abs(got - v) < 1e-6, `${String(k)}: ${got} against ${v}`);
  }
};

test("the box follows renderScore's lerps between the pill, the panel and the board", () => {
  close(scorePillBox(0, 0, MOCKUP), { x: 722.2, y: 13.4, w: 124, h: 23.7, radius: 10 });
  close(scorePillBox(0.5, 0, MOCKUP), { x: 666.2, y: 13.4, w: 180, h: 66.85, radius: 11 });
  close(scorePillBox(1, 0, MOCKUP), { x: 610.2, y: 13.4, w: 236, h: 110, radius: 12 });
  close(scorePillBox(1.1, 0, MOCKUP), { w: 247.2, h: 110, radius: 12 });
  close(scorePillBox(1, 0.5, MOCKUP), { x: 423.6, y: 47.4, w: 338, h: 177, radius: 14 });
  close(scorePillBox(1, 1, MOCKUP), { x: 237, y: 81.4, w: 440, h: 244, radius: 16 });
});

test("the pill is as wide as its words, its padding and its chip, and grows leftward", () => {
  assert.equal(pillAround(MOCKUP, {}), MOCKUP);
  for (const scale of [0.8, 1, 2]) {
    const { padL, padR, gap, chipPadH } = PILL_FACE;
    const grown = pillAround({ ...MOCKUP, scale }, { place: 50, total: 70 });
    const row = (padL + padR + 2 * chipPadH + gap) * scale + 50 + 70 + 2 * PILL_BORDER;
    const box = scorePillBox(0, 0, grown);
    assert.ok(box.w >= row && box.w < row + 2, `scale ${scale}: ${box.w} around a row of ${row}`);
    close({ right: box.x + box.w }, { right: MOCKUP.right });
    close(scorePillHitBox(0, 0, grown, 44), { x: box.x, w: box.w });
    close(scorePillBox(1, 0, grown), scorePillBox(1, 0, { ...MOCKUP, scale }));
  }
});

test("the pill's widest rest holds its words in every language, and its brief one the same without them", () => {
  for (const locale of SUPPORTED_LOCALES)
    for (const position of [1, 2, 3, 4]) {
      const at = (place: string, of: string) => pillAround(MOCKUP, pricedWords(1, locale, { place, total: 20, of })).restW;
      const [place, of] = [translate(locale, "scorePill.place", { position: `${position}°` }), translate(locale, "scorePill.of", { target: 21 })];
      assert.ok(at(place, of) <= REST_W.full, `${locale}, ${place}: ${at(place, of)}`);
      assert.ok(at(`${position}°`, "/21") <= REST_W.brief, `${locale}, ${position}: ${at(`${position}°`, "/21")}`);
    }
});

test("the words are priced as the table's text grows them: with the OS setting up to the table's cap, and the title where the viewer holds no seat", () => {
  const at = (os?: number) => pricedWords(1, "en", says(100, 101), os);
  const [plain, capped] = [at(), at(TABLE_FONT_SCALE_MAX)];
  close(capped, { place: plain.place! * TABLE_FONT_SCALE_MAX, total: plain.total! * TABLE_FONT_SCALE_MAX });
  assert.deepEqual(at(3), capped);
  assert.ok(pillAround(MOCKUP, capped).restW > pillAround(MOCKUP, plain).restW);
  assert.deepEqual(Object.keys(pricedWords(1, "en", "Score")), ["title"]);
});

test("the score's digits are priced at the one width they are drawn at, so a point won never moves the pill", () => {
  const total = (score: number) => pricedWords(1, "en", says(score)).total!;
  close({ total: total(11) }, { total: total(20) });
});

test("the press target is 44 pt tall around the pill at rest, and the panel itself when open", () => {
  close(scorePillHitBox(0, 0, MOCKUP, 44), { x: 722.2, y: 3.25, w: 124, h: 44 });
  close(scorePillHitBox(1, 0, MOCKUP, 44), { x: 610.2, y: 3.25, w: 236, h: 120.15 });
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
  close(scorePillRow(2, 0, 1, 1), { x: 8, y: 65, scale: 1 });
  close(scorePillRow(2, 1, 1, 1), { x: 162, y: 118, scale: 1.2 });
  close(scorePillRow(1, 0, 2, 1), { x: 16, y: 90, scale: 1 });
  close(scorePillHeader(0, 1, 1), { x: 12, y: 7 });
  close(scorePillHeader(1, 1, 1), { x: 164, y: 18 });
});

test("the shadow lifts with whichever of open and board is further along", () => {
  assert.equal(scorePillLift(0, 0), 0);
  assert.equal(scorePillLift(0.5, 1), 1);
  assert.equal(scorePillLift(1.1, 0), 1);
});

test("the open panel is as tall as its rows: two teams take half the standings of four seats", () => {
  close(scorePillBox(1, 0, MOCKUP), { h: 110 });
  close(scorePillBox(1, 0, { ...MOCKUP, rows: 2 }), { h: 70 });
  close(scorePillBox(1, 0, { ...MOCKUP, rows: 3 }), { h: 90 });
});

test("the panel keeps the pill's right edge and top at every stage of the opening, its overshoot too, at any rows and fit", () => {
  for (const [rows, fit] of [[2, 1], [4, 1], [4, 0.7]]) {
    for (const open of [0, 0.25, 0.5, 1, 1.1]) {
      const box = scorePillBox(open, 0, { ...MOCKUP, rows, fit });
      close({ right: box.x + box.w, top: box.y }, { right: MOCKUP.right, top: MOCKUP.top });
    }
  }
});

const LOW = 390;

test("beside a medal with room to spare the panel is full size, and past it the whole panel is drawn smaller", () => {
  assert.equal(pillFit(MOCKUP, 534, LOW, 4), 1);
  const fit = pillFit(MOCKUP, 654, LOW, 4);
  assert.ok(fit < 1 && scorePillBox(1.1, 0, { ...MOCKUP, fit }).x > 654);
  const wide = { ...MOCKUP, restW: 157 };
  const overshot = scorePillBox(1.1, 0, { ...wide, fit: pillFit(wide, 654, LOW, 4) });
  close({ air: overshot.x - 654 }, { air: 6 });
  close(scorePillBox(1, 0, { ...MOCKUP, fit }), { w: 236 * fit, h: 110 * fit });
  close(scorePillRow(3, 0, 1, fit), { x: 8 * fit, y: 85 * fit, scale: fit });
  close(scorePillRow(3, 1, 1, fit), { x: 162, y: 155, scale: 1.2 });
  close(scorePillHeader(0, 1, fit), { x: 12 * fit, y: 7 * fit, scale: fit });
});

test("over a seat the whole panel is drawn small enough to end above it", () => {
  const foot = MOCKUP.top + 88;
  const pill = { ...MOCKUP, fit: pillFit(MOCKUP, 534, foot, 4) };
  const { y, h } = scorePillBox(1, 0, pill);
  close({ foot: y + h }, { foot });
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