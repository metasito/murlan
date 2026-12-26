// The frame the table is drawn inside: its margins, the cutout, and the pads they leave.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  actionBtnSize,
  HAND_ZONE_GAP,
  CHIP_H,
  HAND_WIDTH_SHARE,
  KEY_ASPECT,
  CLEAR,
} from "../../components/seatLayout.ts";
import { drawnShortEdge, tableScale } from "../../components/cardFaceModel.ts";
import { bannerTop, computeTableFrame, sideMargin } from "../../components/tableFrame.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";


describe("bannerTop", () => {
  // The HUD chips sit at the head of the felt and carry whose turn it is, the
  // countdown and the hand count — the very things an AFK or seat-takeover
  // notice is explaining, so the banner starts below them.
  const topPad = 47;
  const insets = { top: topPad, bottom: 0, left: 0, right: 0 };
  const landscape = (height: number, top = topPad) => bannerTop(tableLayout({ width: 2 * height, height, insets: { ...insets, top } }), top);
  const atScale = (scale: number) => landscape(drawnShortEdge(scale));

  test("in landscape the banner starts below the HUD chips", () => {
    const top = atScale(1);
    assert.ok(top >= topPad + CHIP_H(1), `${top} still overlaps the chips`);
  });

  test("portrait — every menu screen — is left exactly where it was", () => {
    assert.equal(bannerTop(null, topPad), topPad);
  });

  test("a zero inset still clears the chips in landscape", () => {
    assert.ok(landscape(drawnShortEdge(1), 0) >= CHIP_H(1));
  });

  // The chips this clears are inside the table's frame, and on a window past
  // the scale cap that frame starts `surplus` lower than the safe pad does.
  test("a surplus moves the chips down, and the banner with them", () => {
    const capped = drawnShortEdge(4);
    assert.ok(Math.abs(landscape(capped + 2 * 62) - landscape(capped) - 62) < 1e-9);
  });

  test("scales with the table, so a tablet's banner clears a tablet's chips", () => {
    const one = atScale(1);
    const two = atScale(2);
    assert.ok(two > one, `${two} is no lower than ${one}`);
    assert.ok(two >= topPad + CHIP_H(2), `${two} still overlaps a tablet's chips`);
  });
});


describe("sideMargin", () => {
  const NONE = { top: 0, bottom: 0, left: 0, right: 0 };

  test("48 on the design's own window, clear of a 44 pt notch, less on a narrower phone, never under 14", () => {
    assert.equal(sideMargin(844, NONE, 1), 48);
    assert.ok(sideMargin(780, NONE, 1) < 48);
    assert.equal(sideMargin(600, NONE, 1), 14);
    assert.equal(sideMargin(844, { top: 0, bottom: 0, left: 44, right: 44 }, 1), 48);
  });

  test("a cutout on either side is cleared, by both sides alike", () => {
    assert.equal(sideMargin(844, { top: 0, bottom: 0, left: 59, right: 0 }, 1), 59 + CLEAR.edge);
    assert.equal(sideMargin(844, { top: 0, bottom: 0, left: 0, right: 59 }, 1), 59 + CLEAR.edge);
  });

  test("the table stands on the window's centre line, off every cutout, whichever side it is on", () => {
    for (const { width, height } of WINDOWS)
      for (const insets of Object.values(INSETS)) {
        const f = computeTableFrame({ width, height, insets, scale: tableScale({ width, height }) });
        assert.equal(f.tableLeft, f.tableRight);
        assert.ok(f.tableLeft >= Math.max(insets.left, insets.right));
      }
  });
});

describe("computeTableFrame", () => {
  const insets = { top: 20, bottom: 10, left: 44, right: 44 };
  const frameOf = (over: Partial<{ width: number; insets: typeof insets; scale: number }> = {}) =>
    computeTableFrame({ width: 800, height: 390, insets, scale: 1, ...over });

  // Each edge is the safe-area inset or the table's own padding, whichever is further in.
  test("each edge clears both the safe area and the table's own padding", () => {
    const f = frameOf();
    assert.equal(f.tableTop, 20);
    assert.equal(f.tableLeft, 44 + CLEAR.edge);
    assert.equal(f.tableRight, 44 + CLEAR.edge);
    assert.equal(f.tableBottom, 20);
    assert.ok(f.pad > 0, "nothing separates the chrome from the table's edge");
  });

  test("a screen with no insets at all still keeps the chrome off the rim", () => {
    const f = frameOf({ insets: { top: 0, bottom: 0, left: 0, right: 0 } });
    assert.ok(f.tableTop > 0, "the chrome starts at the very top of the screen");
    assert.ok(f.tableRight > 0, "the chrome runs to the very right of the screen");
    assert.ok(f.tableBottom > 0, "the hand sits on the bottom edge of the screen");
  });

  test("web reads the same real insets as native — no fixed fallback pads", () => {
    const f = frameOf();
    assert.equal(f.topPad, insets.top);
    assert.equal(f.bottomPad, insets.bottom);
    assert.equal(f.leftPad, insets.left);
    assert.equal(f.rightPad, insets.right);
  });

  test("the hand gets what the two buttons at the cutout and their gaps leave", () => {
    const f = frameOf();
    const tableW = 800 - insets.left - insets.right;
    assert.equal(f.handAvailW, tableW - (actionBtnSize(1) * KEY_ASPECT + HAND_ZONE_GAP) * 2);
  });

  test("the hand row leaves room for both side buttons", () => {
    const f = frameOf();
    assert.ok(f.handAvailW > 0);
    assert.ok(f.handAvailW < 800 - actionBtnSize(1) * KEY_ASPECT * 2);
  });

  // A button that shrinks below a thumb on a small phone is a button that gets
  // mis-tapped; a button frozen at 64 on a tablet is a button that shrinks.
  test("the buttons scale up with the table but never below a thumb", () => {
    assert.ok(actionBtnSize(2) > actionBtnSize(1));
    assert.equal(actionBtnSize(0.1), 48);
  });

  test("a tablet's keys outgrow a phone's by less than its cards do, so the hand keeps most of its table", () => {
    const scale = tableScale({ width: 1112, height: 834 });
    assert.ok(actionBtnSize(scale) > actionBtnSize(1.2) * 1.2);
    assert.ok(actionBtnSize(scale) / actionBtnSize(1.2) < scale / 1.2);
    const f = frameOf({ width: 1112, scale });
    assert.ok(f.handAvailW / (1112 - f.tableLeft - f.tableRight) > 0.55);
  });

  test("the hand aims at its share of the width and never stretches past it", () => {
    const f = frameOf({ width: 844 });
    assert.equal(f.handRoomW, 844 * HAND_WIDTH_SHARE);
    // The floor: on this device the share is the tighter of the two, which is
    // the whole point — otherwise the hand would spread across the felt.
    assert.ok(f.handRoomW < f.handAvailW);
  });

  test("a narrow screen falls back to what the row actually has", () => {
    // On a small phone the buttons leave less than the share asks for, and
    // the row cannot be given width that is not there.
    const f = frameOf({ width: 480 });
    assert.equal(f.handRoomW, Math.min(f.handAvailW, 480 * HAND_WIDTH_SHARE));
    assert.ok(f.handRoomW <= f.handAvailW);
  });

  test("the field takes what the seats leave it, capped by its own share", () => {
    const f = frameOf({ width: 844 });
    const tableW = 844 - f.tableLeft - f.tableRight;
    assert.ok(f.fieldRoomW <= 844 * 0.55);
    assert.ok(f.fieldRoomW > 0);
    // Neither arc may take the whole table: together they still leave the
    // seats their columns.
    assert.ok(f.fieldRoomW < tableW);
    assert.ok(f.handRoomW < 844);
  });

  // Numbers, not the formula again: restating the bound passes whatever either term holds.
  test("the field takes its share of the smallest phone: the seats' columns, their hands held before them, leave it more", () => {
    const noInsets = { top: 0, bottom: 0, left: 0, right: 0 };
    const small = computeTableFrame({ width: 568, height: 320, insets: noInsets, scale: tableScale({ width: 568, height: 320 }) });
    assert.equal(Math.round(small.fieldRoomW), 312);
  });
});
