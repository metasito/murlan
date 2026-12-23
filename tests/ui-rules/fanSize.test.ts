// tests/ui-rules/fanSize.test.ts — every seat's hand is drawn at one share of the owner's size, `FAN_SIZE`, and at that
// share the round's result note has its room under the side hands at every window and safe area the table is run over.
// A larger share is the first thing to break it: every place it fails is named at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawnFanBounds, FAN_SIZE, fanCorners, fanRoom, heldFan } from "../../components/fanGeometry.ts";
import { drawnDisc, SEAT_COUNT, seatCountRise } from "../../components/seatLayout.ts";
import { noticeBox, tableNoteKind } from "../../components/table/noticeModel.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";

test("every seat's hand is the same share of the owner's size, three quarters of it at the least", () => {
  assert.ok(FAN_SIZE >= 0.75 && FAN_SIZE <= 1);
  const h = (side: "top" | "left" | "right") => heldFan(side, 1, 1).backs[0]!.h;
  assert.deepEqual([h("top"), h("left"), h("right")], [48 * FAN_SIZE, 48 * FAN_SIZE, 48 * FAN_SIZE]);
});

test("at FAN_SIZE the result note fits under the side hands at every window and safe area", () => {
  const short: string[] = [];
  for (const { width, height } of WINDOWS)
    for (const [name, insets] of Object.entries(INSETS)) {
      const l = tableLayout({ width, height, insets });
      const { y, h } = l.noteRoom.result;
      const kind = tableNoteKind(h, l.scale);
      const box = noticeBox(kind, l.scale);
      const drawn = 2 * box.padY + (kind === "tableNote" ? 1 + box.lines : 1) * (box.lineHeight ?? box.fontSize);
      const clear = y >= l.anchors.left.y + drawnFanBounds(l.scale).sideH / 2 - 0.01;
      if (drawn > h || !clear) short.push(`${width}x${height} ${name}: ${drawn.toFixed(1)} in ${h.toFixed(1)}`);
    }
  assert.deepEqual(short, []);
});

test("a hand draws inside the room the table gives it", () => {
  const [drawn, room] = [drawnFanBounds(1), fanRoom(1)];
  assert.ok(drawn.topReach <= room.topReach, `the top hand reaches ${drawn.topReach}, its room ends at ${room.topReach}`);
  assert.ok(drawn.sideReach <= room.sideReach, `a side hand reaches ${drawn.sideReach}, its room ends at ${room.sideReach}`);
});

test("the top seat's count badge stands clear of its hand, at any count", () => {
  for (const n of [2, 3, 5, 9, 13, 18]) {
    const hand = Math.min(...fanCorners({ dx: 0, dy: 0 }, "top", n, 1).flat().map(([, y]) => y));
    const badgeFoot = drawnDisc(1) / 2 - seatCountRise("top", 1, SEAT_COUNT);
    assert.ok(badgeFoot < hand - 1, `${n} cards: the badge reaches ${badgeFoot}, the hand starts at ${hand}`);
  }
});
