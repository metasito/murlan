// tests/ui-rules/fanSize.test.ts — every seat's hand is drawn at one size, and at that size the round's result note has its
// room under the side hands at every window and safe area the table is run over. A larger one is the first thing to break
// it: every place it fails is named at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { drawnFanBounds, FAN, heldFan } from "../../components/fanGeometry.ts";
import { noticeBox, tableNoteKind } from "../../components/table/noticeModel.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";

test("every seat's hand is the same size, and its last card stands out from it", () => {
  const h = (count: number) => (["top", "left", "right"] as const).map((side) => heldFan(side, count, 1).backs[0]!.h);
  assert.deepEqual(h(2), [FAN.cardH, FAN.cardH, FAN.cardH]);
  assert.equal(new Set(h(1)).size, 1);
  assert.ok(h(1)[0]! > 1.1 * FAN.cardH);
});

test("the result note fits under the side hands at every window and safe area", () => {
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
