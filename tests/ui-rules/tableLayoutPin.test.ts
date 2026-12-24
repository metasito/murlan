// tests/ui-rules/tableLayoutPin.test.ts — tableLayout on every viewport and safe area must land on
// the places pinned in tests/fixtures/tableLayout.json, which the per-caller copies it replaced
// computed (#1684's first commit).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { cardScale, physicalTouchTarget } from "../../components/cardFaceModel.ts";
import { bannerTop, type EdgeInsets } from "../../components/tableFrame.ts";
import { figureReach } from "../../components/seatLayout.ts";
import { drawnFanBounds } from "../../components/fanGeometry.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { TABLETS } from "../helpers/tableScenes.ts";

const [, IPAD_PRO] = TABLETS;
const VIEWPORTS = [
  { name: "iPhone SE landscape", width: 568, height: 320 },
  { name: "iPhone 12 landscape", width: 844, height: 390 },
  { name: "iPhone Pro Max landscape", width: 956, height: 440 },
  { name: "iPad landscape", width: 1112, height: 834 },
  { ...IPAD_PRO, name: "iPad Pro landscape" },
];

const INSETS: Record<string, EdgeInsets> = {
  none: { top: 0, bottom: 0, left: 0, right: 0 },
  "island and home bar": { top: 0, left: 62, bottom: 21, right: 62 },
  island: { top: 0, left: 62, bottom: 0, right: 0 },
  "status bar and notch": { top: 24, left: 47, right: 34, bottom: 0 },
};

const DIRS = ["top", "bottom", "left", "right"] as const;

function cases() {
  return VIEWPORTS.flatMap((vp) => Object.keys(INSETS).map((insets) => ({ viewport: vp.name, insets })));
}

function place(c: { viewport: string; insets: string }) {
  const { width, height } = VIEWPORTS.find((vp) => vp.name === c.viewport)!;
  const insets = INSETS[c.insets];
  return { width, height, insets, scale: cardScale(Math.min(height, width / 1.5)) };
}

function current(c: { viewport: string; insets: string }) {
  const at = place(c);
  const layout = tableLayout(at);
  return {
    anchors: layout.anchors,
    seatPoints: Object.fromEntries(DIRS.map((d) => [d, layout.seatPoint(d)])),
    floatTop: layout.floatTop,
    chipsBottom: bannerTop(at.width > at.height ? layout : null, at.insets.top),
    tableBox: layout.tableBox,
    dock: layout.dock,
    pill: layout.pill,
    votes: layout.votes,
    sentence: layout.sentence,
    corners: layout.corners,
  };
}

function derived(c: { viewport: string; insets: string }) {
  const at = place(c);
  const layout = tableLayout(at);
  const { pill, frame, buttons, furniture: u } = layout;
  const hat = layout.anchors.left.x + figureReach(layout.scale, "left").half;
  return {
    actual: {
      votes: layout.votes,
      floatBeside: layout.floatBeside,
      bannerBand: layout.bannerBand,
      tableCentre: layout.tableCentre,
    },
    expected: {
      votes: {
        x: hat + frame.pad,
        y: pill.top + pill.restH + frame.pad / 2,
        w: layout.anchors.top.x - (drawnFanBounds(at.scale).topW / 2 + frame.pad) - (hat + frame.pad),
        h: physicalTouchTarget(u),
      },
      floatBeside: { giocaTopFromBottom: at.height - buttons.gioca.y, left: layout.rim.x + frame.pad, right: layout.rim.x + frame.pad, mirrored: false },
      bannerBand: { left: frame.tableLeft + frame.pad, right: frame.tableRight + frame.pad },
      tableCentre: { x: (frame.tableLeft + at.width - frame.tableRight) / 2, y: (frame.tableTop + at.height - frame.surplus) / 2 },
    },
  };
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PIN = JSON.parse(readFileSync(path.join(repoRoot, "tests/fixtures/tableLayout.json"), "utf8")) as {
  case: { viewport: string; insets: string };
  layout: unknown;
}[];

describe("the table lays out where it was pinned", () => {
  test("the pin covers every case, and nothing else", () => {
    assert.deepEqual(
      PIN.map((p) => p.case),
      cases()
    );
  });

  for (const { case: c, layout } of PIN) {
    test(`${c.viewport}, ${c.insets}`, () => assert.deepEqual(current(c), layout));
  }
});

describe("the overlay places stand where the score pill, GIOCA and the frame put them", () => {
  for (const c of cases()) {
    test(`${c.viewport}, ${c.insets}`, () => {
      const { actual, expected } = derived(c);
      assert.deepEqual(actual, expected);
    });
  }
});
