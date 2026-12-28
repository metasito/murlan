// tests/ui-rules/cardPlace.test.ts — the one card of a page is whole in the window, or in what a keyboard leaves of it,
// with room for a finger in every row; and shut it is a menu card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardPlace, EMPTY_NEEDS, FORM, FORM_NEEDS, formRows, LEAF_TALL, shutCard, type Left } from "../../components/cardPlace.ts";
import type { Page } from "../../components/pageFrame.ts";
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

test("shut, the card on a phone lying down is a menu card's shape at the card's own corner", () => {
  const place = cardPlace(pageOf(852, 343, IPHONE), { needs: FORM_NEEDS, rows: FORM_ROWS });
  const shut = shutCard(place)!;
  assert.ok(Math.abs(shut.h / shut.w - LEAF_TALL) < 0.01, `${shut.w}x${shut.h}`);
  assert.deepEqual([shut.x, shut.y, shut.h], [place.x, place.y, place.h]);
});
