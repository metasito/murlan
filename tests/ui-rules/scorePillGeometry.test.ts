import { test } from "node:test";
import assert from "node:assert/strict";
import { PILL_BORDER, PILL_FACE, PILL_HEADER, PILL_ROW, PILL_ROW_SET, REST_W, pillAround, pillFit, pricedWords, rowNameRoom, scorePillBox, scorePillFades, scorePillHitBox, scorePillRow } from "../../components/table/scorePillModel.ts";
import { faceWordsWidth } from "../../components/table/noticeWidth.ts";
import { TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { SUPPORTED_LOCALES, translate } from "../../shared/i18n.ts";

const PILL = { right: 846.2, openRight: 806.2, top: 13.4, restH: 23.7, restW: 124, centreX: 457, unit: 1, rows: 4, fit: 1, scale: 1, brief: false };
const says = (total: number, target = 21) => ({ place: translate("en", "scorePill.place", { position: "2nd" }), total, of: translate("en", "scorePill.of", { target }) });

const close = <T extends object>(actual: T, expected: Partial<Record<keyof T, number>>) => {
  for (const [k, v] of Object.entries(expected) as [keyof T, number][]) {
    const got = actual[k] as number;
    assert.ok(Math.abs(got - v) < 1e-6, `${String(k)}: ${got} against ${v}`);
  }
};

test("the box grows from the pill to the panel, whose right edge moves in beside the seat it opens over", () => {
  close(scorePillBox(0, PILL), { x: 722.2, y: 13.4, w: 124, h: 23.7, radius: 12 });
  close(scorePillBox(0.5, PILL), { x: 674.2, y: 13.4, w: 152, h: 77.85, radius: 12 });
  close(scorePillBox(1, PILL), { x: 626.2, y: 13.4, w: 180, h: 132, radius: 12 });
  close(scorePillBox(1.1, PILL), { x: 624.52, w: 181.68, h: 132 });
});

test("the pill is as wide as its words, its padding and its chip, and grows leftward", () => {
  assert.equal(pillAround(PILL, {}), PILL);
  for (const scale of [0.8, 1, 2]) {
    const { padL, padR, gap, chipPadH } = PILL_FACE;
    const grown = pillAround({ ...PILL, scale }, { place: 50, total: 70 });
    const row = (padL + padR + 2 * chipPadH + gap) * scale + 50 + 70 + 2 * PILL_BORDER;
    const box = scorePillBox(0, grown);
    assert.ok(box.w >= row && box.w < row + 2, `scale ${scale}: ${box.w} around a row of ${row}`);
    close({ right: box.x + box.w }, { right: PILL.right });
    close(scorePillHitBox(0, grown, 44), { x: box.x, w: box.w });
    close(scorePillBox(1, grown), scorePillBox(1, { ...PILL, scale }));
  }
});

test("the pill's widest rest holds its words in every language, and its brief one the same without them", () => {
  for (const locale of SUPPORTED_LOCALES)
    for (const position of [1, 2, 3, 4]) {
      const at = (place: string, of: string) => pillAround(PILL, pricedWords(1, locale, { place, total: 20, of })).restW;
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
  assert.ok(pillAround(PILL, capped).restW > pillAround(PILL, plain).restW);
  assert.deepEqual(Object.keys(pricedWords(1, "en", "Score")), ["title"]);
});

test("the score's digits are priced at the one width they are drawn at, so a point won never moves the pill", () => {
  const total = (score: number) => pricedWords(1, "en", says(score)).total!;
  close({ total: total(11) }, { total: total(20) });
});

test("the press target is 44 pt tall around the pill at rest, and the panel itself when open", () => {
  close(scorePillHitBox(0, PILL, 44), { x: 722.2, y: 3.25, w: 124, h: 44 });
  close(scorePillHitBox(1, PILL, 44), { x: 626.2, y: 3.25, w: 180, h: 142.15 });
});

test("the chip fades out in the first third of the open, the panel in from .3 to .8", () => {
  close(scorePillFades(0.2), { chip: 0.4, panel: 0 });
  close(scorePillFades(0.55), { chip: 0, panel: 0.5 });
});

test("a row stands at its place, drawn as large as the panel is", () => {
  close(scorePillRow(2, 1, 1), { x: 5, y: 75 });
  close(scorePillRow(1, 2, 1), { x: 10, y: 98 });
  close(scorePillRow(3, 1, 0.5), { x: 2.5, y: 50.5 });
});

test("the open panel is as tall as its rows: two teams take half the standings of four seats", () => {
  for (const rows of [2, 3, 4]) {
    const { h } = scorePillBox(1, { ...PILL, rows });
    const last = PILL_ROW.y + (rows - 1) * PILL_ROW.step + PILL_ROW.h;
    assert.ok(h > last && h < last + PILL_ROW.x + 2, `${rows} rows end at ${last} in ${h}`);
  }
});

test("the most a round pays, and three digits of points, stand whole in their columns", () => {
  const width = (words: string) => faceWordsWidth("bold", { size: PILL_ROW_SET.points, tracking: 0, upper: false, tabular: true }, "en", words, "linear");
  assert.ok(width("+5") <= PILL_ROW_SET.gain, `+5: ${width("+5")}`);
  assert.ok(width("101") <= PILL_ROW_SET.total + PILL_ROW_SET.between, `101: ${width("101")}`);
});

test("a team's name stands whole beside its two players, in every language", () => {
  for (const locale of SUPPORTED_LOCALES)
    for (const team of ["A", "B"]) {
      const name = translate(locale, "lobby.team", { team });
      const width = faceWordsWidth("bold", { size: PILL_ROW_SET.text, tracking: 0, upper: false }, locale, name);
      assert.ok(width <= rowNameRoom(2), `${name}: ${width} in ${rowNameRoom(2)}`);
    }
});

test("the panel keeps the pill's top at every stage of the opening, and stands at its own right edge from the first frame past it", () => {
  for (const [rows, fit] of [[2, 1], [4, 1], [4, 0.7]]) {
    for (const open of [0, 0.25, 0.5, 1, 1.1]) {
      const box = scorePillBox(open, { ...PILL, rows, fit });
      close({ right: box.x + box.w, top: box.y }, { right: PILL.right - 40 * Math.min(1, open), top: PILL.top });
    }
  }
});

const LOW = 360;

test("beside a medal with room to spare the panel is full size, and past it the whole panel is drawn smaller", () => {
  assert.equal(pillFit(PILL, 534, LOW, 4), 1);
  const fit = pillFit(PILL, 654, LOW, 4);
  const overshot = scorePillBox(1.1, { ...PILL, fit });
  assert.ok(fit < 1 && overshot.x > 654);
  const wide = { ...PILL, restW: 157 };
  close({ air: scorePillBox(1.1, { ...wide, fit: pillFit(wide, 654, LOW, 4) }).x - 654 }, { air: 2 });
  close(scorePillBox(1, { ...PILL, fit }), { w: 180 * fit, h: 132 * fit });
});

test("over the pile the whole panel is drawn small enough to end above it", () => {
  const foot = PILL.top + 88;
  const { y, h } = scorePillBox(1, { ...PILL, fit: pillFit(PILL, 534, foot, 4) });
  close({ foot: y + h }, { foot });
});

test("the header ends as far inside the panel's right edge as it starts inside its left", () => {
  close({ right: PILL_HEADER.x + PILL_HEADER.w }, { right: scorePillBox(1, PILL).w - PILL_HEADER.x });
});
