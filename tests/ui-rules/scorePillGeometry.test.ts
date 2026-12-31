import { test } from "node:test";
import assert from "node:assert/strict";
import { OPEN_W, PILL_BORDER, PILL_FACE, PILL_ROW, PILL_ROW_SET, REST_W, pillAround, pillFit, pillOpen, pricedWords, rowNameNeed, rowNameRoom, rowNameSet, rowNameSize, scorePillBox, scorePillFades, scorePillHitBox, scorePillRow } from "../../components/table/scorePillModel.ts";
import { faceWordsWidth } from "../../components/table/noticeWidth.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { SUPPORTED_LOCALES, translate } from "../../shared/i18n.ts";

const PILL = { left: 101, openLeft: 162, top: 13.4, restH: 23.7, restW: 124, centreX: 457, unit: 1, rows: 4, openW: OPEN_W, fit: 1, scale: 1, brief: false };
const says = (total: number, target = 21) => ({ place: translate("en", "scorePill.place", { position: "2nd" }), total, of: translate("en", "scorePill.of", { target }) });

const close = <T extends object>(actual: T, expected: Partial<Record<keyof T, number>>) => {
  for (const [k, v] of Object.entries(expected) as [keyof T, number][]) {
    const got = actual[k] as number;
    assert.ok(Math.abs(got - v) < 1e-6, `${String(k)}: ${got} against ${v}`);
  }
};

test("the box grows from the pill to the panel, whose left edge moves in beside the seat it opens over", () => {
  close(scorePillBox(0, PILL), { x: 101, y: 13.4, w: 124, h: 23.7, radius: 12 });
  close(scorePillBox(0.5, PILL), { x: 131.5, y: 13.4, w: 157, h: 77.85, radius: 12 });
  close(scorePillBox(1, PILL), { x: 162, y: 13.4, w: 190, h: 132, radius: 12 });
  close(scorePillBox(1.1, PILL), { x: 162, w: 191.98, h: 132 });
});

test("the pill is as wide as its words, its padding and its chip, and grows rightward", () => {
  assert.equal(pillAround(PILL, {}), PILL);
  for (const scale of [0.8, 1, 2]) {
    const { padL, padR, gap, chipPadH } = PILL_FACE;
    const grown = pillAround({ ...PILL, scale }, { place: 50, total: 70 });
    const row = (padL + padR + 2 * chipPadH + gap) * scale + 50 + 70 + 2 * PILL_BORDER;
    const box = scorePillBox(0, grown);
    assert.ok(box.w >= row && box.w < row + 2, `scale ${scale}: ${box.w} around a row of ${row}`);
    close(box, { x: PILL.left });
    close(scorePillHitBox(0, grown, 48), { x: box.x, w: box.w });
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
  for (const locale of SUPPORTED_LOCALES) {
    const at = (of: string) => pillAround(PILL, pricedWords(1, locale, { place: translate(locale, "scorePill.us"), total: 48, of })).restW;
    assert.ok(at(`  ${translate(locale, "scorePill.them")} 48`) <= REST_W.full, `${locale}, two teams`);
    assert.ok(at(" – 48") <= REST_W.brief, `${locale}, two teams in brief`);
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

test("the press target is 48 pt tall around the pill at rest, and the panel itself when open", () => {
  close(scorePillHitBox(0, PILL, 48), { x: 101, y: 1.25, w: 124, h: 48 });
  close(scorePillHitBox(1, PILL, 48), { x: 162, y: 1.25, w: 190, h: 144.15 });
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
    for (const name of [...["A", "B"].map((team) => translate(locale, "lobby.team", { team })), translate(locale, "scorePill.us"), translate(locale, "scorePill.them")]) {
      const width = faceWordsWidth("bold", { size: PILL_ROW_SET.text, tracking: 0, upper: false }, locale, name);
      assert.ok(width <= rowNameRoom(2, true), `${name}: ${width} in ${rowNameRoom(2, true)}`);
    }
});

test("the panel keeps the pill's top at every stage of the opening, and stands at its own left edge from the first frame past it", () => {
  for (const [rows, fit] of [[2, 1], [4, 1], [4, 0.7]]) {
    for (const open of [0, 0.25, 0.5, 1, 1.1]) {
      const box = scorePillBox(open, { ...PILL, rows, fit });
      close(box, { x: PILL.left + 61 * Math.min(1, open), y: PILL.top });
    }
  }
});

const LOW = 360;

test("beside a medal with room to spare the panel is full size, and past it the whole panel is drawn smaller", () => {
  assert.equal(pillFit(PILL, 434, LOW, 4), 1);
  const fit = pillFit(PILL, 314, LOW, 4);
  const overshot = scorePillBox(1.1, { ...PILL, fit });
  assert.ok(fit < 1 && overshot.x + overshot.w < 314);
  const wide = { ...PILL, restW: 157 };
  const drawn = scorePillBox(1.1, { ...wide, fit: pillFit(wide, 314, LOW, 4) });
  close({ air: 314 - drawn.x - drawn.w }, { air: 2 });
  close(scorePillBox(1, { ...PILL, fit }), { w: 190 * fit, h: 132 * fit });
});

test("over the pile the whole panel is drawn small enough to end above it", () => {
  const foot = PILL.top + 88;
  const { y, h } = scorePillBox(1, { ...PILL, fit: pillFit(PILL, 434, foot, 4) });
  close({ foot: y + h }, { foot });
});

test("the panel grows until its longest name stands whole, never past its room, and sets a name smaller before it cuts it", () => {
  const openTo = (right: number, name: number, gains = false) => pillOpen(PILL, right, { name, figures: 1, gains }).openW;
  assert.equal(openTo(600, 20), OPEN_W, "a short name leaves the panel as it is");
  for (const gains of [false, true]) close({ room: rowNameRoom(1, gains, openTo(600, 140, gains)) }, { room: 140 });
  const { x, w } = scorePillBox(1.1, pillOpen(PILL, 380, { name: 400, figures: 1, gains: false }));
  close({ end: x + w }, { end: 380 - 2 });
  assert.equal(rowNameSize(100, 120), PILL_ROW_SET.text);
  close({ size: rowNameSize(100, 90) }, { size: PILL_ROW_SET.text * 0.9 });
  close({ size: rowNameSize(100, 10) }, { size: PILL_ROW_SET.text * 0.8 });
});

test("a name of twenty letters stands whole in the open standings of a phone 844 wide, clear of the top seat's hand", () => {
  for (const insets of [{ top: 0, bottom: 0, left: 0, right: 0 }, { top: 0, bottom: 21, left: 47, right: 47 }]) {
    const layout = tableLayout({ width: 844, height: 390, insets, reactions: true });
    const { right, foot } = layout.standings;
    for (const name of ["Massimiliano_Ferrari", "alessandro_bianchi90"]) {
      const need = rowNameNeed(name, "it");
      const pill = pillOpen({ ...layout.pill, fit: pillFit(layout.pill, right, foot, 4) }, right, { name: need, figures: 1, gains: false });
      assert.ok(rowNameSize(need, rowNameRoom(1, false, pill.openW)) * need / PILL_ROW_SET.text <= rowNameRoom(1, false, pill.openW) + 1e-6, `${name} is cut`);
      const { x, w } = scorePillBox(1.1, pill);
      assert.ok(x + w <= right, `${name}: the panel ends at ${x + w}, past ${right}`);
    }
  }
});

test("a name too long for a small phone's open standings stands whole in two lines, no taller than its row", () => {
  for (const [width, height] of [[568, 320], [667, 375], [1024, 768]]) {
    const { pill, standings: { right, foot } } = tableLayout({ width, height, insets: { top: 0, bottom: 0, left: 0, right: 0 }, reactions: true });
    const name = "Konstantinos_Maximil";
    const { openW } = pillOpen({ ...pill, fit: pillFit(pill, right, foot, 4) }, right, { name: rowNameNeed(name, "it"), figures: 1, gains: true });
    const room = rowNameRoom(1, true, openW);
    for (const text of [1, 1.3]) {
      const { lines, fontSize, lineHeight } = rowNameSet(name, room, pill.unit, "it", text);
      assert.equal(lines.join(""), name);
      assert.equal(lines.length, 2, `${width}`);
      for (const line of lines) assert.ok((rowNameNeed(line, "it", text) * fontSize) / PILL_ROW_SET.text <= room * pill.unit + 0.5, `${width}: ${line} is cut`);
      assert.ok(2 * lineHeight! * text <= PILL_ROW.h * pill.unit + 1e-6);
    }
    assert.deepEqual(rowNameSet("Ana", room, pill.unit, "it").lines, ["Ana"]);
    const alone = rowNameSet("Konstantinos", room, pill.unit, "it");
    assert.deepEqual(alone.lines, ["Konstantinos"], `${width}: one line draws it larger than two`);
    assert.ok((rowNameNeed("Konstantinos", "it") * alone.fontSize) / PILL_ROW_SET.text <= room * pill.unit + 0.5, `${width}: it is cut`);
  }
});
