// tests/ui-rules/cardPlace.test.ts — the one card of a page is whole in the window, or in what a keyboard leaves of it,
// with room for a finger in every row; and shut it is a menu card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forgetPress, lastPress, liftPose, notePress } from "../../components/cardLift.ts";
import { cardPlace, EMPTY_NEEDS, FOOT_NEEDS, FORM, FORM_NEEDS, formRows, type Left } from "../../components/cardPlace.ts";
import type { Page } from "../../components/pageFrame.ts";
import { FRAME_TALL } from "../../components/parts/frameModel.ts";
import { stageChrome } from "../../components/rooms/stageChrome.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";

const NONE = { top: 0, bottom: 0, left: 0, right: 0 };
const IPHONE = { top: 0, bottom: 21, left: 59, right: 59 };
const ACROSS_MOST = 718;
/** The window, its insets, and what a keyboard leaves of it. */
const LYING = [[852, 343, IPHONE, 150], [844, 390, NONE, 160], [667, 375, NONE, 160], [568, 320, NONE, 146], [995, 560, NONE, 0], [1180, 820, NONE, 400]] as const;
const UPRIGHT = [[320, 568, NONE, 300], [390, 844, NONE, 500], [820, 1180, NONE, 800]] as const;

/** As `usePage` has it, without a player's larger text. */
function pageOf(width: number, height: number, insets: typeof NONE): Page {
  const { k, span, back, title, first, last } = stageChrome({ width, height }, insets);
  const across = Math.min(ACROSS_MOST, span);
  const foot = Math.max(insets.bottom, height - last);
  const side = (width - across) / 2;
  return { lying: width > height, spare: false, w: across, h: height - first - foot, foot, across, head: { y: back.y, back: back.h, gap: title.x - back.x - back.w, title: title.size, k }, top: first, slab: across, left: side, right: side };
}

const FORM_ROWS = 3;
const cases = [...LYING, ...UPRIGHT].flatMap(([w, h, insets, over]) => [null, ...(over ? [{ from: 0, to: over }] : [])].map((left: Left | null) => ({ where: `${w}x${h}${left ? " over a keyboard" : ""}`, w, h, left, page: pageOf(w, h, insets) })));

test("the card is whole in what there is of the window, clear of the way back, and its words are whole in it", () => {
  for (const { where, w, h, left, page } of cases) {
    for (const [what, options] of [["a form", { needs: FORM_NEEDS, rows: FORM_ROWS, left }], ["an empty page", { needs: EMPTY_NEEDS, headed: true }]] as const) {
      const place = cardPlace(page, options);
      const foot = left && what === "a form" ? left.to : h;
      assert.ok(place.x >= 0 && place.y >= 0 && place.x + place.w <= w + 0.5 && place.y + place.h <= foot + 0.5, `${where}: ${what} is cut`);
      const back = { right: page.left + page.head.back, foot: place.head + page.head.back };
      assert.ok(place.x >= back.right || place.y >= back.foot, `${where}: ${what} lies over the way back`);
      const { column, leaf } = place;
      assert.ok(column.w >= 200 && column.x + column.w <= place.w && column.y + column.h <= place.h + 0.5, `${where}: the words of ${what} have ${column.w}`);
      if (leaf) assert.ok(place.along === "x" ? column.x >= leaf.w : column.y >= leaf.h, `${where}: the words of ${what} lie over the figure`);
    }
  }
});

test("upright, a view with words under its key has a card as much taller, and the figure and the fields stay where they were", () => {
  for (const { where, page } of cases.filter(({ page }) => !page.lying)) {
    const [without, footed] = [false, true].map((stands) => cardPlace(page, { needs: FORM_NEEDS, rows: FORM_ROWS, foot: { h: FOOT_NEEDS, stands } }));
    assert.deepEqual([without!.y, without!.leaf, without!.column.y], [footed!.y, footed!.leaf, footed!.column.y], where);
    if (footed!.leaf) assert.equal(footed!.h - without!.h, FOOT_NEEDS, where);
  }
});

test("rows are a finger tall where they stand over each other, and a strip holds one with its key", () => {
  for (const { where, left, page } of cases) {
    const { strip, column } = cardPlace(page, { needs: FORM_NEEDS, rows: FORM_ROWS, left });
    if (page.lying && left && left.to < 200) assert.ok(strip, `${where}: a form is laid out in ${left.to}`);
    if (strip) assert.ok(column.h >= 2 * TOUCH_TARGET_MIN, `${where}: ${column.h} for a title and a field`);
    else {
      const { row, gap } = formRows(FORM_ROWS, column.h, FORM.head, FORM.foot);
      assert.ok(row >= TOUCH_TARGET_MIN && gap > 0);
      if (page.lying) assert.ok(FORM.head + FORM.foot + FORM_ROWS * row + (FORM_ROWS + 1) * gap <= column.h + 0.5, `${where}: the key is cut`);
    }
  }
});

test("a strip gives up its figure for three fields side by side where two leave it standing", () => {
  const across = { ...pageOf(932, 430, IPHONE), w: 814, across: 814 };
  const strip = (abreast: number) => cardPlace(across, { needs: FORM_NEEDS, rows: FORM_ROWS, abreast, left: { from: 0, to: 210 } });
  assert.ok(strip(2).leaf);
  assert.equal(strip(3).leaf, null);
  assert.ok(strip(3).column.w > strip(2).column.w);
});

test("shut, the card on a phone lying down is a menu card's shape, as tall as the card", () => {
  const place = cardPlace(pageOf(852, 343, IPHONE), { needs: FORM_NEEDS, rows: FORM_ROWS });
  const leaf = place.leaf!;
  assert.ok(Math.abs(leaf.h / leaf.w - FRAME_TALL) < 0.01, `${leaf.w}x${leaf.h}`);
  assert.equal(leaf.h, place.h);
});

test("a card comes up from the pressed place, small and nearly on its edge, only ever grows on its way, and lands flat in its own", () => {
  const spot = { x: 228, y: 360 };
  for (const { where, page } of cases) {
    const { x, y, leaf } = cardPlace(page, { needs: FORM_NEEDS, rows: FORM_ROWS });
    if (!leaf) continue;
    const card = { middle: { x: x + leaf.w / 2, y: y + leaf.h / 2 }, w: leaf.w };
    const ways = Array.from({ length: 21 }, (_, i) => liftPose(i / 20, spot, card));
    const [first, last] = [ways[0], ways[20]];
    assert.ok(first && last);
    assert.deepEqual([card.middle.x + first.x, card.middle.y + first.y].map(Math.round), [spot.x, spot.y], where);
    assert.ok(first.opacity === 0 && first.scale * card.w < 30 && Math.abs(first.edge) > 60, where);
    assert.deepEqual([last.opacity, last.scale, ...[last.x, last.y, last.edge, last.lean].map(Math.abs)], [1, 1, 0, 0, 0, 0], where);
    ways.reduce((was, now) => (assert.ok(now.scale > was.scale, where), now));
  }
});

test("a key pressed from a keyboard says no place, and forgets the one before it", () => {
  notePress({ pageX: 3, pageY: 4 });
  assert.deepEqual(lastPress(), { x: 3, y: 4 });
  notePress({});
  assert.equal(lastPress(), null);
  notePress({ pageX: 3, pageY: 4 });
  forgetPress();
  assert.equal(lastPress(), null);
});
