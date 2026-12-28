// The copy of a table's picture that a window is drawn from: enough pixels, no edge in sight, and no larger than it need be.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clothCopyFor, CLOTH_COPIES, RIM_ART, TABLE_ART } from "../../components/table/clothRect.ts";
import { tableLayout } from "../../components/tableLayout.ts";

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const WINDOWS = [
  { width: 568, height: 320, density: 2, copy: "whole" },
  { width: 844, height: 390, density: 3, copy: "wide" },
  { width: 932, height: 430, density: 3, copy: "wideMid" },
  { width: 1376, height: 1032, density: 2, copy: "tableMid" },
  { width: 1920, height: 1080, density: 1, copy: "table" },
  { width: 2560, height: 1440, density: 1, copy: "tableMid" },
  { width: 1512, height: 982, density: 2, copy: "tableLarge" },
] as const;

for (const { width, height, density, copy } of WINDOWS) {
  test(`a table at ${width}x${height}, density ${density}`, () => {
    const { rim } = tableLayout({ width, height, insets: NO_INSETS });
    assert.equal(clothCopyFor(rim, { width, height }, density), copy);
    assert.ok(CLOTH_COPIES[copy].px >= (rim.w / RIM_ART.rimW) * density);
  });
}

test("an iPhone whose cutouts stand beside the table draws a copy with a pixel for each of its own", () => {
  for (const [width, height, side, copy] of [[812, 375, 50, "wide"], [852, 393, 59, "wide"], [874, 402, 62, "wide"], [912, 420, 68, "wide"], [932, 430, 59, "wideMid"], [956, 440, 62, "wideMid"]] as const)
    for (const bottom of [0, 21]) {
      const { rim } = tableLayout({ width, height, insets: { top: 0, right: side, bottom, left: side } });
      assert.equal(clothCopyFor(rim, { width, height }, 3), copy, `${width}x${height}, ${bottom} under it`);
      assert.ok(CLOTH_COPIES[copy].px >= (rim.w / RIM_ART.rimW) * 3);
    }
});

test("the head of a table drawn past both sides of the window has a copy of its own", () => {
  const window = { width: 1920, height: 1080 };
  const w = window.width * 1.36;
  const rim = { x: (window.width - w) / 2, y: 80, w, h: window.height };
  assert.equal(clothCopyFor(rim, window, 1), "head");
  assert.equal(clothCopyFor(rim, window, 2), "headLarge");
});

test("a table behind a page of a phone held upright is sharp from over its rail to the window's foot", () => {
  // The page that chooses a cloth on an iPhone 17 Pro and Pro Max, `y` its rail's place in a browser and under the camera's cutout, as components/LookTable.tsx lays it out.
  for (const [width, height, y] of [[402, 874, 130], [402, 874, 192], [440, 956, 130], [440, 956, 192]] as const) {
    const w = Math.max(width * 1.36, ((height - y) / (TABLE_ART.h - TABLE_ART.rimY)) * RIM_ART.rimW);
    const rim = { x: (width - w) / 2, y, w, h: height };
    const copy = clothCopyFor(rim, { width, height }, 3);
    assert.ok(CLOTH_COPIES[copy].px >= (w / RIM_ART.rimW) * 3, `${width}x${height}, its rail at ${y}, is drawn from ${copy}`);
  }
});

test("where only the whole picture reaches the window's edges, it is drawn", () => {
  assert.equal(clothCopyFor({ x: 60, y: 200, w: 270, h: 640 }, { width: 390, height: 844 }, 3), "whole");
});
