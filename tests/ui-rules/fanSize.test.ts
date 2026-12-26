// tests/ui-rules/fanSize.test.ts — each seat's hand is drawn to its medal's size, and at that size the round's result note has its
// room between the side hands at every window and safe area the table is run over. A larger one is the first thing to break
// it: every place it fails is named at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawnFanBounds, heldFan } from "../../components/fanGeometry.ts";
import { noticeBox, tableNoteKind } from "../../components/table/noticeModel.ts";
import { seatDisc } from "../../components/seatLayout.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";

test("a hand's cards are sized by the medal they are held before, and its last card stands out from them", () => {
  const h = (side: "top" | "left" | "right", count: number, scale: number) => heldFan(side, count, scale).backs[0]!.h;
  for (const scale of [0.8, 1, 2]) {
    for (const side of ["top", "left", "right"] as const) {
      const share = h(side, 13, scale) / seatDisc(scale, side);
      assert.ok(share > 0.6 && share < 0.9, `${side}: ${share}`);
      assert.ok(h(side, 1, scale) > 1.1 * h(side, 13, scale));
    }
    assert.equal(h("left", 6, scale), h("right", 6, scale));
  }
});

test("the result note fits between the side hands at every window and safe area", () => {
  const short: string[] = [];
  for (const { width, height } of WINDOWS)
    for (const [name, insets] of Object.entries(INSETS)) {
      const l = tableLayout({ width, height, insets });
      const { x, w, h } = l.noteRoom.result;
      const kind = tableNoteKind(h, l.scale);
      const box = noticeBox(kind, l.scale);
      const drawn = 2 * box.padY + (kind === "tableNote" ? 1 + box.lines : 1) * (box.lineHeight ?? box.fontSize);
      const { sideReach } = drawnFanBounds(l.scale);
      const clear = x >= l.anchors.left.x + sideReach && x + w <= l.anchors.right.x - sideReach;
      if (drawn > h || !clear) short.push(`${width}x${height} ${name}: ${drawn.toFixed(1)} in ${h.toFixed(1)}`);
    }
  assert.deepEqual(short, []);
});
