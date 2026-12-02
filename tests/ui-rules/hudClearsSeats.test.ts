// The HUD's two end-of-round panels never cover a seat: the open standings and the round's result.
import { test } from "node:test";
import assert from "node:assert/strict";
import { intersects, tableRects, type Rect } from "../../components/tableRects.ts";
import { scorePillBox } from "../../components/table/scorePillModel.ts";
import { SEATS_MAX } from "../../shared/seats.ts";

const PHONES = [
  [844, 390],
  [667, 375],
  [932, 430],
  [740, 360],
] as const;
const WINDOWS = [...PHONES, [1112, 834], [1180, 820]] as const;
const SEATS = ["seatTop", "seatLeft", "seatRight", "nameTop", "nameLeft", "nameRight", "fanTop", "fanLeft", "fanRight"] as const;

function table(width: number, height: number) {
  return tableRects({
    width,
    height,
    insets: { top: 0, bottom: 0, left: 0, right: 0 },
    locale: "it",
    state: {
      seats: { top: { name: "Besnik", cards: 13 }, left: { name: "Gent", cards: 13 }, right: { name: "Luan", cards: 13 } },
      hand: { cards: 13, onTurn: false, faceDown: false },
      pile: 2,
      chips: { combo: [], turn: [] },
    },
  });
}

const covered = (panel: Rect, rects: ReturnType<typeof table>["rects"]) =>
  SEATS.filter((name) => {
    const r = rects[name];
    return r !== null && intersects(panel, r);
  });

test("the standings, open on four seats, cover no seat, name or fan on a phone", () => {
  for (const [w, h] of PHONES) {
    const { layout, rects } = table(w, h);
    assert.ok(rects.nameRight && rects.seatRight, `${w}×${h}: no right seat to clear`);
    const open = scorePillBox(1, 0, { ...layout.pill, rows: SEATS_MAX });
    assert.deepEqual(covered(open, rects), [], `${w}×${h}: the open standings at ${JSON.stringify(open)}`);
  }
});

test("the round's result centres on the pile inside the pile band, and covers no seat, name or fan", () => {
  for (const [w, h] of WINDOWS) {
    const { layout, rects } = table(w, h);
    const { result, pileBand, anchors } = layout;
    assert.ok(Math.abs(result.x + result.w / 2 - anchors.pile.x) < 0.5, `${w}×${h}: off the pile's centre`);
    assert.ok(result.y >= pileBand.y && result.y + result.h <= pileBand.y + pileBand.h + 0.5, `${w}×${h}: out of the pile band`);
    assert.ok(result.w >= 200, `${w}×${h}: a ${result.w} wide slot`);
    assert.deepEqual(covered(result, rects), [], `${w}×${h}: the result at ${JSON.stringify(result)}`);
  }
});
