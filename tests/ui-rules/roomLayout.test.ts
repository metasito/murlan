// tests/ui-rules/roomLayout.test.ts — the room behind a way to play, in numbers: everything on
// the screen at once, nothing laid over anything else, and every target big enough.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hubLayout } from "../../components/rooms/hubLayout.ts";
import { placeAt, placesLayout, waitingLayout } from "../../components/rooms/placesLayout.ts";
import { roomLayout, SEATS, seatX } from "../../components/rooms/roomLayout.ts";
import type { Box } from "../../components/homeCardField.ts";
import { TOUCH_TARGET_MIN } from "../../lib/tokens.ts";

const NONE = { top: 0, bottom: 0, left: 0, right: 0 };
const WINDOWS = [
  ...[[568, 320], [667, 375], [844, 390], [932, 430], [1180, 820], [1152, 720], [320, 568], [375, 667], [390, 844], [430, 932], [820, 1180]].map(
    ([width, height]) => ({ width, height, insets: NONE })
  ),
  { width: 844, height: 390, insets: { top: 0, bottom: 21, left: 47, right: 47 } },
  { width: 390, height: 844, insets: { top: 47, bottom: 34, left: 0, right: 0 } },
];
const named = WINDOWS.map((window) => ({ name: `${window.width}x${window.height}${window.insets === NONE ? "" : " notched"}`, window, room: roomLayout(window, window.insets) }));
const LABEL = 14;

const cross = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;

test("the way back, the tracks, the players and the button stand clear of each other and inside the window", () => {
  for (const { name, window, room } of named) {
    const { seats } = room;
    const parts: Record<string, Box> = {
      back: room.back,
      action: room.action,
      players: { x: seats.x, y: seats.labelY, w: seats.span, h: seats.y - seats.labelY + seats.keyY + seats.keyH },
    };
    room.rows.forEach(({ labelY, track }, i) => {
      parts[`track ${i + 1}`] = { ...track, y: labelY, h: track.y + track.h - labelY };
      assert.ok(track.y - labelY >= LABEL, `${name}: the label of track ${i + 1} touches it`);
    });
    const list = Object.entries(parts);
    for (const [part, box] of list) {
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= window.width + 0.5 && box.y + box.h <= window.height + 0.5, `${name}: the ${part} leaves the window`);
    }
    list.forEach(([a, boxA], i) => {
      for (const [b, boxB] of list.slice(i + 1)) assert.ok(!cross(boxA, boxB), `${name}: the ${a} lies over the ${b}`);
    });
  }
});

test("everything that is pressed is at least a finger wide and tall", () => {
  for (const { name, room } of named) {
    const { seats } = room;
    const targets = [room.back, room.action, { w: seats.w, h: seats.keyY + seats.keyH }, ...room.rows.map(({ track }) => ({ w: track.w / SEATS, h: track.h }))];
    for (const { w, h } of targets) assert.ok(w >= TOUCH_TARGET_MIN && h >= TOUCH_TARGET_MIN, `${name}: ${w} x ${h}`);
  }
});

test("the players stand in one line that fills their side, in pairs when they are two teams", () => {
  for (const { name, room } of named) {
    const { seats } = room;
    for (const split of [false, true]) {
      const at = Array.from({ length: SEATS }, (_, slot) => seatX(seats, slot, split));
      assert.ok(Math.abs(at[0] - seats.w / 2 - seats.x) < 0.01, `${name}: the first`);
      assert.ok(Math.abs(at[SEATS - 1] + seats.w / 2 - seats.x - seats.span) < 0.01, `${name}: the last`);
      const gaps = at.slice(1).map((x, i) => x - at[i] - seats.w);
      assert.ok(Math.min(...gaps) >= 0, `${name}: they overlap`);
      assert.equal(gaps[1] > gaps[0] * 2, split, `${name}: the gap between the pairs`);
    }
    assert.ok(seats.nameY >= seats.w * 1.4 && seats.keyY >= seats.nameY + seats.nameSize, `${name}: a name touches the portrait or the key`);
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
      const { back, top, line, code, share, bots, action } = room;
      standClear(`${name} for ${count}${pairs ? " in teams" : ""}`, window, { back, top, line, code, share, bots, action, ...seats }, ["back", "code", "share", "bots", "action"]);
    }
  }
});

test("the line under the places is read from as far off as the names over it, and has the height for one row", () => {
  const SMALL = 16;
  for (const { name, window } of named) {
    const { line, lineK, places } = placesLayout(window, window.insets);
    if (window.width >= 1024) assert.ok(SMALL * lineK >= places.nameSize - 2, `${name}: the line is ${SMALL * lineK} beside names of ${places.nameSize}`);
    assert.ok(line.h >= SMALL * lineK, `${name}: the line is taller than its box`);
  }
});

test("the friends' hub keeps its two ways on apart and every one of them on the screen", () => {
  for (const { name, window } of named) {
    const { back, action, create, join } = hubLayout(window, window.insets);
    standClear(name, window, { back, action, places: create.places, track: create.track, code: join.code, watch: join.watch, enter: join.enter }, ["back", "action", "code", "watch", "enter"]);
    assert.ok(!cross(join.hint, join.code) && !cross(join.hint, action), `${name}: the line under the code touches the code or the button`);
    assert.ok(create.track.w / 4 >= TOUCH_TARGET_MIN, `${name}: a table's key is ${create.track.w / 4} wide`);
  }
});
