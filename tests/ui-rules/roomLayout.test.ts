// tests/ui-rules/roomLayout.test.ts — the room behind a way to play, in numbers: everything on
// the screen at once, nothing laid over anything else, and every target big enough.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hubLayout } from "../../components/rooms/hubLayout.ts";
import { pairBox, pairNameRoom, placeAt, placesLayout, SEATS, waitingLayout } from "../../components/rooms/placesLayout.ts";
import { lookPlaces } from "../../components/lookPlaces.ts";
import { lineCutsOf } from "../../components/parts/trackCuts.ts";
import { switchRow } from "../../components/switchRows.ts";
import { roomCloth } from "../../components/parts/roomCloth.ts";
import { roomWindow, stageChrome } from "../../components/rooms/stageChrome.ts";
import type { Box } from "../../components/homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";

const NONE = { top: 0, bottom: 0, left: 0, right: 0 };
const WINDOWS = [
  ...[[568, 320], [667, 375], [844, 390], [932, 430], [1180, 820], [1920, 1080], [2560, 1080], [1152, 720], [440, 360], [500, 480], [320, 568], [375, 667], [390, 844], [430, 932], [820, 1180]].map(
    ([width, height]) => ({ width, height, insets: NONE })
  ),
  { width: 844, height: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 } },
  { width: 390, height: 844, insets: { top: 47, bottom: 34, left: 0, right: 0 } },
];
/** What a room has to stand in: where the window is too small for it, it scrolls. */
const inside = (window: (typeof WINDOWS)[number]) => ({ ...window, ...roomWindow(window) });
const named = WINDOWS.map(inside).map((window, i) => ({ name: `${window.width}x${window.height}${window.insets === NONE ? "" : " notched"}`, window, room: placesLayout(window, window.insets) }));

const cross = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;

test("the cloths and the chosen back lie on the table, under its rail", () => {
  const rail = 18;
  const { cloths, swatch, chosen, h } = lookPlaces({ w: 752, h: 288, foot: 26, lying: true, backs: 5, cloths: 6, rail });
  assert.equal(h, 288);
  assert.ok(Math.min(...cloths.map(({ y }) => y), chosen.y) >= rail - 0.01, "one of them lies on the rail");
  assert.ok(Math.max(...cloths.map((cloth) => cloth.y + cloth.h)) <= h + 0.01, "a cloth's name is under the page's foot");
  assert.ok(swatch >= 60, `a cloth is ${swatch} high`);
});

test("every room has its choices, its line and its one button in the same places", () => {
  for (const { name, window, room } of named) {
    for (const count of [2, 3, 4]) {
      const seats = Object.fromEntries(
        Array.from({ length: count }, (_, slot) => {
          const { x, y } = placeAt(room, slot, count, false);
          return [`place ${slot + 1}`, { x: x - room.places.w / 2, y, w: room.places.w, h: room.places.keyY + room.places.keyH }];
        })
      );
      const { back, line, table, format, action } = room;
      standClear(`${name} for ${count}`, window, { back, line, table, format, action, ...seats }, ["back", "table", "format", "action", "place 1"]);
    }
    assert.ok(room.table.w / SEATS >= TOUCH_TARGET_MIN - 0.01, `${name}: a table's key is ${room.table.w / SEATS} wide`);
    assert.ok(room.places.nameY >= room.places.w * 1.4 && room.places.keyY >= room.places.nameY + room.places.nameSize, `${name}: a name touches the portrait or the key`);
    const { action, last } = { ...room, last: stageChrome(window, window.insets).last };
    assert.ok(Math.abs(action.y + action.h - last) < 0.01, `${name}: the button ends at ${action.y + action.h}, not at ${last}`);
    assert.deepEqual(waitingLayout(window, window.insets).action, action, `${name}: the waiting room has its button elsewhere`);
    if (room.landscape) {
      assert.ok(room.places.y >= stageChrome(window, window.insets).first - 0.01, `${name}: the players stand over the first line`);
      assert.ok(room.places.y >= roomCloth(window).y, `${name}: the players stand on the room's steps`);
    }
  }
});

test("on a wide window what a page or a room holds begins on its cloth, under the steps of the rim", () => {
  for (const { name, window } of named.filter(({ window }) => window.width > window.height && window.height >= 600)) {
    const { first, back } = stageChrome(window, window.insets);
    const cloth = roomCloth(window).y;
    assert.ok(first >= cloth + 4, `${name}: begins at ${first.toFixed(1)}, the cloth at ${cloth.toFixed(1)}`);
    assert.ok(first >= back.y + back.h, `${name}: under the title row`);
    const { create, join } = hubLayout(window, window.insets);
    for (const { panel } of [create, join]) assert.ok(panel.y >= cloth + 4, `${name}: a panel climbs over the rim`);
  }
});

test("two teams stand in pairs, whoever is chosen", () => {
  for (const { name, room } of named.filter(({ room }) => room.landscape)) {
    const at = Array.from({ length: SEATS }, (_, slot) => placeAt(room, slot, SEATS, true).x);
    const gaps = at.slice(1).map((x, i) => x - at[i] - room.places.w);
    assert.ok(Math.min(...gaps) >= 0 && gaps[1] > gaps[0] * 2, `${name}: ${gaps}`);
  }
});

function standClear(name: string, window: { width: number; height: number }, parts: Record<string, Box>, pressed: string[]) {
  const list = Object.entries(parts);
  for (const [part, box] of list) {
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= window.width + 0.5 && box.y + box.h <= window.height + 0.5, `${name}: the ${part} leaves the window`);
  }
  list.forEach(([a, boxA], i) => {
    for (const [b, boxB] of list.slice(i + 1)) assert.ok(!cross(boxA, boxB), `${name}: the ${a} lies over the ${b}`);
  });
  for (const part of pressed) assert.ok(parts[part].w >= TOUCH_TARGET_MIN - 0.01 && parts[part].h >= TOUCH_TARGET_MIN - 0.01, `${name}: the ${part} is ${parts[part].w} x ${parts[part].h}`);
}

test("the online room's places, lines and keys stand clear of each other and inside the window", () => {
  for (const { name, window } of named) {
    const room = waitingLayout(window, window.insets);
    const { places } = room;
    for (const [count, pairs] of [[2, false], [3, false], [4, false], [4, true]] as const) {
      const seats = Object.fromEntries(
        Array.from({ length: count }, (_, slot) => {
          const { x, y } = placeAt(room, slot, count, pairs);
          return [`place ${slot + 1}`, { x: x - places.w / 2, y, w: places.w, h: places.keyY + places.keyH }];
        })
      );
      const { back, format, line, code, share, bots, action } = room;
      standClear(`${name} for ${count}${pairs ? " in teams" : ""}`, window, { back, format, line, code, share, bots, action, ...seats }, ["back", "code", "share", "bots", "action"]);
      standClear(`${name} for ${count} with nobody there yet`, window, { back, format, line, code, share, status: room.status, ...seats }, ["back", "code", "share"]);
    }
  }
});

test("a pair's hollow holds both names clear of its edge and of each other, and ends under them where nobody has a key", () => {
  for (const { name, window } of named) {
    const room = placesLayout(window, window.insets);
    const names = pairNameRoom(room);
    const [first, second] = [0, 1].map((slot) => placeAt(room, slot, 4, true));
    const [keyed, bare] = [pairBox(room, 0, 4), pairBox(room, 0, 4, false)];
    assert.ok(names > room.places.w && first.x - names / 2 > bare.x && second.x + names / 2 < bare.x + bare.w, `${name}: a name reaches the hollow's edge`);
    const other = pairBox(room, 1, 4);
    if (room.landscape) assert.ok(bare.x >= 0 && bare.x + bare.w < other.x && other.x + other.w <= window.width, `${name}: the two hollows touch or leave the window`);
    assert.ok(first.x + names / 2 < second.x - names / 2, `${name}: two partners' names touch`);
    assert.ok(Math.abs(keyed.h - bare.h - room.places.keyH) < 0.01 && bare.y + bare.h >= first.y + room.places.nameY + room.places.nameSize, `${name}: the hollow cuts the names or keeps the keys' height`);
  }
});

test("the settings' switches are rows while a finger has room on each, and two abreast on less", () => {
  assert.equal(switchRow(3 * 60, 3, 50), 50, "no taller than the row across from them");
  assert.equal(switchRow(3 * 54, 3, 56), 48);
  assert.equal(switchRow(3 * 50, 3, 56), TOUCH_TARGET_MIN);
  assert.equal(switchRow(3 * 49, 3, 56), null);
  assert.equal(switchRow(3 * 54, 4, 56), null, "a fourth takes its room from the three");
});

test("a track set in one line gives every name the same size and the same air", () => {
  const names = ["Partita", "Partita breve", "Smazzata singola"].map((label) => ({ label }));
  const [width, ends] = [312, 16];
  const { cuts, letter } = lineCutsOf(names, width, ends);
  assert.deepEqual([cuts[0], Math.round(cuts[3] * 1e6) / 1e6], [0, 1]);
  names.forEach(({ label }, i) => assert.ok(Math.abs((cuts[i + 1] - cuts[i]) * width - ends - label.length * letter) < 0.01, label));
});

test("the line under the places is read from as far off as the names over it, and has the height for one row", () => {
  const SMALL = 16;
  for (const { name, window } of named) {
    const { line, lineK, places } = placesLayout(window, window.insets);
    if (window.width >= 1024) assert.ok(SMALL * lineK >= places.nameSize - 2, `${name}: the line is ${SMALL * lineK} beside names of ${places.nameSize}`);
    assert.ok(line.h >= SMALL * lineK, `${name}: the line is taller than its box`);
  }
});

test("the friends' hub is two panels of one build, with everything on them apart and on the screen", () => {
  for (const { name, window } of named) {
    const { back, landscape, create, join, or } = hubLayout(window, window.insets);
    standClear(name, window, { back, or, create: create.keys, places: create.thing, table: create.row, title: create.head, code: join.thing, line: join.row, name: join.head, watch: join.watch, enter: join.enter }, ["back", "create", "table", "code", "watch", "enter"]);
    assert.ok(create.row.w / 4 >= TOUCH_TARGET_MIN, `${name}: a table's key is ${create.row.w / 4} wide`);
    const [dx, dy] = [join.panel.x - create.panel.x, join.panel.y - create.panel.y];
    assert.ok(landscape ? Math.abs(dy) < 0.01 : Math.abs(dx) < 0.01, `${name}: the panels are not in line`);
    for (const part of ["panel", "head", "thing", "row", "keys"] as const) {
      const [a, b] = [create[part], join[part]];
      for (const off of [b.x - a.x - dx, b.y - a.y - dy, b.w - a.w, b.h - a.h]) assert.ok(Math.abs(off) < 0.01, `${name}: the ${part} of the second panel is off by ${off}`);
    }
  }
});
