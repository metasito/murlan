// The copy of a table's picture that a window is drawn from: enough pixels, no edge in sight, and no larger than it need be.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clothCopyFor, CLOTH_COPIES, RIM_ART, TABLE_ART } from "../../components/table/clothRect.ts";
import { PAST_WINDOW } from "../../components/boxStyle.ts";
import { shakeMs, swayShare, tableShake, type ImpactTier } from "../../components/impact.ts";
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

const beside = (side: number, bottom = 0, top = 0) => ({ top, right: side, bottom, left: side });
const SCREENS: { of: string; width: number; height: number; density: number; insets: typeof NO_INSETS }[] = [
  ...([[667, 375, 2, 0], [736, 414, 3, 0], [812, 375, 3, 44], [812, 375, 3, 50], [844, 390, 3, 47], [852, 393, 3, 59], [874, 402, 3, 62], [896, 414, 2, 48], [896, 414, 3, 44], [912, 420, 3, 68], [926, 428, 3, 47], [932, 430, 3, 59], [956, 440, 3, 62]] as const).flatMap(
    ([width, height, density, side]) => [beside(side, side && 21), beside(side), { ...NO_INSETS, left: side }, NO_INSETS].map((insets) => ({ of: "iPhone", width, height, density, insets }))
  ),
  ...([[812, 343, 44], [844, 340, 47], [852, 343, 59], [874, 352, 62], [932, 380, 59], [956, 390, 62]] as const).map(([width, height, side]) => ({ of: "iPhone's browser", width, height, density: 3, insets: beside(side, 21) })),
  ...([[640, 360, 2], [780, 360, 3], [800, 360, 3], [873, 393, 2.75], [915, 412, 2.625], [915, 412, 3.5], [992, 448, 3]] as const).flatMap(
    ([width, height, density]) => [NO_INSETS, beside(40), beside(48, 0, 24), { ...NO_INSETS, left: 40, right: 48 }].map((insets) => ({ of: "Android", width, height, density, insets }))
  ),
  ...([[1024, 768], [1080, 810], [1112, 834], [1133, 744], [1180, 820], [1194, 834], [1210, 834], [1366, 1024], [1376, 1032]] as const).flatMap(
    ([width, height]) => [NO_INSETS, beside(0, 20, 24)].map((insets) => ({ of: "iPad", width, height, density: 2, insets }))
  ),
  ...([[960, 600, 2], [1280, 800, 1.5], [1280, 800, 2], [1333, 800, 1.5], [1480, 924, 2]] as const).map(([width, height, density]) => ({ of: "Android tablet", width, height, density, insets: NO_INSETS })),
];
const TIERS: ImpactTier[] = ["royal_straight", "roundWon", "matchWon", "bomb", "bomb_on_bomb"];

/** How far, in points, the window reaches past the table's picture, or past a sheet `past` the window's edges, at the worst moment of any landing (`shakeStyle` in components/useTableFeedback.ts). */
function bared({ width, height, density, insets }: (typeof SCREENS)[number], past?: number): number {
  const { rim, scale } = tableLayout({ width, height, insets });
  const unit = rim.w / RIM_ART.rimW;
  const { x, y, w, h } = CLOTH_COPIES[clothCopyFor(rim, { width, height }, density)];
  // Where the piece ends with the whole picture there is nothing more to draw.
  const to = (edge: number, end: number, at: number) => (edge === end ? Infinity * (end || -1) : at);
  const [left, top, right, foot] =
    past === undefined
      ? [to(x, 0, rim.x + (x - TABLE_ART.rimX) * unit), to(y, 0, rim.y + (y - TABLE_ART.rimY) * unit), to(x + w, TABLE_ART.w, rim.x + (x + w - TABLE_ART.rimX) * unit), to(y + h, TABLE_ART.h, rim.y + (y + h - TABLE_ART.rimY) * unit)]
      : [-past, -past, width + past, height + past];
  let worst = -Infinity;
  for (const tier of TIERS)
    for (let ms = 0; ms < shakeMs(tier, false, false); ms++) {
      const s = tableShake(ms, tier);
      const turn = (-s.rot * Math.PI) / 180;
      for (const [cx, cy] of [[0, 0], [width, 0], [0, height], [width, height]]) {
        const [dx, dy] = [cx - width / 2 - s.x * scale * swayShare(width), cy - height / 2 - s.y * scale];
        const px = width / 2 + (dx * Math.cos(turn) - dy * Math.sin(turn)) / s.scale;
        const py = height / 2 + (dx * Math.sin(turn) + dy * Math.cos(turn)) / s.scale;
        worst = Math.max(worst, left - px, top - py, px - right, py - foot);
      }
    }
  return worst;
}

test("no landing shakes anything but the table's room into sight on a phone or a tablet, nor the edge of a piece of its picture", () => {
  assert.deepEqual(SCREENS.filter((screen) => bared(screen, PAST_WINDOW) > 0), []);
  const seen = SCREENS.map((screen) => ({ ...screen, by: bared(screen) })).filter(({ by }) => by > 0);
  assert.deepEqual(seen.map(({ of, width, height, density, insets, by }) => `${of} ${width}x${height}@${density} ${JSON.stringify(insets)}: ${by.toFixed(1)}`), []);
});

test("the head of a table drawn past both sides of the window has a copy of its own", () => {
  const window = { width: 1920, height: 1080 };
  const w = window.width * 1.36;
  const rim = { x: (window.width - w) / 2, y: 80, w, h: window.height };
  assert.equal(clothCopyFor(rim, window, 1), "head");
  assert.equal(clothCopyFor(rim, window, 2), "headLarge");
});

test("on a tablet the page that chooses a cloth and the lesson are drawn from a copy with a pixel for each of its own", () => {
  const sharp = (rim: Parameters<typeof clothCopyFor>[0], window: { width: number; height: number }, density: number, of: string) => {
    const copy = clothCopyFor(rim, window, density);
    assert.ok(CLOTH_COPIES[copy].px >= (rim.w / RIM_ART.rimW) * density, `${of} at ${window.width}x${window.height} is drawn from ${copy}`);
  };
  // `top`: where components/LookTable.tsx lays the rail, in the app and in the browser's page, which is a smaller window drawn larger.
  for (const [width, height, density, top] of [[1376, 1032, 2, 149], [1366, 1024, 2, 148], [1024, 768, 2, 108], [844, 633, 3.26, 87]] as const) {
    const w = width * 1.36;
    sharp({ x: (width - w) / 2, y: top, w, h: height }, { width, height }, density, "the cloth");
    sharp(tableLayout({ width, height, insets: NO_INSETS, reactions: false }).rim, { width, height }, density, "the lesson");
  }
});

test("where only the whole picture reaches the window's edges, it is drawn", () => {
  assert.equal(clothCopyFor({ x: 60, y: 200, w: 270, h: 640 }, { width: 390, height: 844 }, 3), "whole");
});
