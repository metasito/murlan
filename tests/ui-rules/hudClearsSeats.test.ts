// The HUD's two end-of-round panels never cover a seat: the open standings and the round's result.
import { test } from "node:test";
import assert from "node:assert/strict";
import { intersects, tableRects, type Rect } from "../../components/tableRects.ts";
import { pileReachBelow } from "../../components/flightPose.ts";
import { CARD_H, CARD_W, FIELD_SCALE } from "../../components/cardFaceModel.ts";
import { handVisibleH } from "../../components/seatLayout.ts";
import { noticeBox, panelLine } from "../../components/table/noticeModel.ts";
import { pillClearOf, scorePillBox } from "../../components/table/scorePillModel.ts";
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

test("the standings, open on four seats, stop short of the turn chip and the top seat, at the opening's overshoot too", () => {
  const phrase = { it: 119, long: 190 };
  for (const [w, h] of WINDOWS) {
    const { layout, rects } = table(w, h);
    for (const atScaleOne of Object.values(phrase)) {
      const { turn } = layout.chipRow({ combo: 0, turn: atScaleOne * layout.chips });
      for (const rows of [2, SEATS_MAX]) {
        const pill = { ...layout.pill, rows, clearOf: pillClearOf(layout.pill, turn) };
        for (const open of [1, 1.1]) {
          const box = scorePillBox(open, 0, pill);
          assert.ok(box.x > turn.left + turn.w, `${w}×${h}, ${rows} rows, open ${open}: the panel from ${box.x} reaches the chip's ${turn.left + turn.w}`);
        }
        assert.deepEqual(covered(scorePillBox(1, 0, pill), rects), [], `${w}×${h}, ${rows} rows: the open standings`);
      }
    }
  }
});

test("a viewer's lost seat has its panel centred on the pile inside the pile band, and covers no seat, name or fan", () => {
  for (const [w, h] of WINDOWS) {
    const { layout, rects } = table(w, h);
    const { seatLost: result, pileBand, anchors } = layout;
    assert.ok(Math.abs(result.x + result.w / 2 - anchors.pile.x) < 0.5, `${w}×${h}: off the pile's centre`);
    assert.ok(result.y >= pileBand.y && result.y + result.h <= pileBand.y + pileBand.h + 0.5, `${w}×${h}: out of the pile band`);
    assert.ok(result.w >= 200, `${w}×${h}: a ${result.w} wide slot`);
    assert.deepEqual(covered(result, rects), [], `${w}×${h}: the result at ${JSON.stringify(result)}`);
  }
});

test("the round's result holds its strip between the pile and the hand, with room for its two lines", () => {
  for (const [w, h] of WINDOWS) {
    const { layout, rects } = table(w, h);
    const { result, anchors, scale, handCardH, handWindow } = layout;
    const box = noticeBox("roundResult", scale);
    const LINE = 1.3;
    const tall = 2 * box.padY + 2 + (panelLine("main", scale).fontSize + panelLine("hint", scale).fontSize) * LINE;
    const top = result.y + result.h - tall;
    const pileFoot = anchors.pile.y + pileReachBelow(1, CARD_W(scale * FIELD_SCALE), CARD_H(scale * FIELD_SCALE));
    assert.ok(top >= pileFoot, `${w}×${h}: the result from ${top} covers a pile down to ${pileFoot}`);
    assert.ok(result.y + result.h <= handWindow.y + handWindow.h - handVisibleH(handCardH), `${w}×${h}: the result meets the hand`);
    assert.ok(Math.abs(result.x + result.w / 2 - anchors.pile.x) < 0.5, `${w}×${h}: off the pile's centre`);
    assert.deepEqual(covered({ ...result, y: top, h: tall }, rects), [], `${w}×${h}`);
  }
});
