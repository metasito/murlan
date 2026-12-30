// tests/ui-rules/textRoom.test.ts — text grows as far as the player has set it. The rooms and home, where
// everything has a place, get taller for it and scroll; no menu stops it short.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { homeLayout, TITLE_LEADING, type Box } from "../../components/homeCardField.ts";
import { hubLayout } from "../../components/rooms/hubLayout.ts";
import { placeAt, placesLayout, waitingLayout } from "../../components/rooms/placesLayout.ts";
import { ROOM_TITLE_LEADING } from "../../components/rooms/stageChrome.ts";
import { tallHome, tallRoom, textRoom } from "../../components/textRoomModel.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { blankComments, sourcesUnder } from "../helpers/sourceScan.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const NONE = { top: 0, bottom: 0, left: 0, right: 0 };
const WINDOWS = [[568, 320], [667, 375], [844, 390], [932, 430], [1180, 820], [320, 568], [375, 667], [390, 844], [820, 1180]].map(([width, height]) => ({ width, height }));
/** One size as phones have it, then iOS's largest and Android's. */
const SCALES = [1.3, 1.6, 2, 3.1];

const cross = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
function clear(where: string, parts: Record<string, Box>) {
  const list = Object.entries(parts);
  list.forEach(([a, boxA], i) => {
    for (const [b, boxB] of list.slice(i + 1)) assert.ok(!cross(boxA, boxB), `${where}: the ${a} lies over the ${b}`);
  });
}
const each = (check: (where: string, window: (typeof WINDOWS)[number], scale: number, by: number) => void) => {
  for (const window of WINDOWS) for (const scale of SCALES) check(`${window.width}x${window.height} at ${scale}`, window, scale, textRoom(scale));
};

test("a room stands as it is drawn until text outgrows it, and then taller than the text", () => {
  for (const scale of [0.8, 1, 1.2]) assert.equal(textRoom(scale), 1, "drawn for text a fifth larger than usual");
  for (const scale of SCALES) assert.ok(textRoom(scale) >= scale / 1.2);
  const layout = placesLayout(WINDOWS[2], NONE);
  assert.equal(tallRoom(layout, 1), layout);
});

test("a table's room has its title, tracks, players and button clear of each other however large the text", () => {
  each((where, window, scale, by) => {
    const room = tallRoom(placesLayout(window, NONE), by);
    const { back, title, places, line, table, format, action } = room;
    const last = placeAt(room, 3, 4, false);
    clear(where, {
      back,
      title: { ...title, h: title.size * ROOM_TITLE_LEADING * scale },
      line, table, format, action,
      players: { x: places.x, y: places.y, w: places.span, h: last.y - places.y + places.keyY + places.keyH },
    });
    assert.ok(places.keyY - places.nameY >= places.nameSize * scale, `${where}: a name runs into the key under it`);
    assert.ok(action.y + action.h <= window.height * by + 0.5, `${where}: the button is past what scrolls`);
    assert.ok(back.h >= TOUCH_TARGET_MIN && back.h === placesLayout(window, NONE).back.h);
  });
});

test("the rooms where people meet keep their places, words and keys apart however large the text", () => {
  each((where, window, scale, by) => {
    const waiting = tallRoom(waitingLayout(window, NONE), by);
    const { places, line, format, bots, action } = waiting;
    const last = placeAt(waiting, 3, 4, false);
    clear(where, {
      players: { x: places.x, y: places.y, w: places.span, h: last.y - places.y + places.keyY + places.keyH },
      line, format, bots, action,
    });
    assert.ok(places.keyY - places.nameY >= places.nameSize * scale, `${where}: a name runs into the key under it`);

    const { create, join, or } = tallRoom(hubLayout(window, NONE), by);
    clear(`${where}, friends`, { title: create.head, places: create.thing, table: create.row, open: create.keys, or, name: join.head, code: join.thing, line: join.row, watch: join.watch, enter: join.enter });
  });
});

test("home puts its words, its button and its links one under the other", () => {
  each((where, window, scale, by) => {
    // Home is only ever wider than tall; the rooms still stand a narrow window upright.
    if (window.height > window.width) return;
    const { words, action, links, cards, logo } = tallHome(homeLayout(window, NONE), by);
    clear(where, { words, action, links, cards: cards.front, logo });
    assert.ok(words.h >= (words.title * TITLE_LEADING + words.line * 2) * scale, `${where}: no room for the title and a sentence`);
  });
});

test("no menu stops text short of what the player has set", () => {
  const menus = sourcesUnder(root, ["app", "components"], /\.tsx$/).filter(([file]) => !file.startsWith("components/table/") && file !== "components/GameTable.tsx" && file !== "components/CardView.tsx");
  assert.ok(menus.length > 60, `only ${menus.length} files read`);
  const capped = menus.filter(([, text]) => /maxFontSizeMultiplier/.test(blankComments(text))).map(([file]) => file);
  assert.deepEqual(capped, []);
});
