// The HUD's end-of-round panels: the round's result covers no seat, the open standings no seat, and leave the sentence and the reactions tray their side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { intersects, tableRects, type Rect } from "../../components/tableRects.ts";
import { pileReachBelow } from "../../components/flightPose.ts";
import { CARD_H, CARD_W, FIELD_SCALE } from "../../components/cardFaceModel.ts";
import { figureReach, handVisibleH } from "../../components/seatLayout.ts";
import { noticeBox, panelLine } from "../../components/table/noticeModel.ts";
import { roundRowScale, roundRowWidth, type NoticeLocale } from "../../components/table/noticeWidth.ts";
import { pillAround, pillFit, pillOpen, scorePillBox } from "../../components/table/scorePillModel.ts";
import { scoreWords } from "../helpers/tableScenes.ts";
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
      chips: { turn: [] },
    },
  });
}

const covered = (panel: Rect, rects: ReturnType<typeof table>["rects"]) =>
  SEATS.filter((name) => {
    const r = rects[name];
    return r !== null && intersects(panel, r);
  });

/** The smallest a point of the open standings may be drawn. */
const READABLE = 0.7;

test("the standings, open on four seats, stop short of the menu key, the top seat and its hand, the left seat's hat and the pile, at the opening's overshoot too", () => {
  for (const [w, h] of WINDOWS) {
    const { layout, rects } = table(w, h);
    const scores = [{}, scoreWords("en", { width: w, height: h }, { total: 100, target: 101, place: 2 })];
    const { seats: { top }, anchors } = layout;
    for (const score of scores) {
      const atRest = pillAround(layout.pill, score);
      for (const rows of [2, SEATS_MAX]) {
        const fitted = { ...atRest, rows, fit: pillFit(atRest, layout.standings.right, layout.standings.foot, rows) };
        const pill = pillOpen(fitted, layout.standings.right, { name: Infinity, figures: 1, gains: true });
        for (const open of [1, 1.1]) {
          const box = scorePillBox(open, pill);
          const end = box.x + box.w;
          assert.ok(end < Math.min(top.x, rects.fanTop!.x, layout.sentence.x), `${w}×${h}, ${rows} rows, open ${open}: the panel ends at ${end}, over the top seat`);
          const hat = anchors.left.x + figureReach(layout.scale, "left").half;
          assert.ok(box.x >= hat && box.x >= rects.menu!.x + rects.menu!.w, `${w}×${h}, ${rows} rows, open ${open}: the panel from ${box.x} is over the left seat's hat to ${hat}, or the menu key`);
          assert.ok(box.y + box.h <= rects.pile!.y, `${w}×${h}, ${rows} rows, open ${open}: the panel ends at ${box.y + box.h}, over the pile`);
          assert.ok(pill.fit * pill.unit > READABLE, `${w}×${h}, ${rows} rows: drawn at ${pill.fit * pill.unit}`);
        }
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

test("the round's result fits its strip in every language, the next round's vote beside it, and keeps the table's scale where there is room", () => {
  const locales: NoticeLocale[] = ["en", "it", "sq"];
  for (const [w, h] of [...WINDOWS, [568, 320], [874, 402], [1024, 768], [1366, 1024]] as const) {
    const { layout } = table(w, h);
    for (const locale of locales) {
      for (const vote of [false, true]) {
        const drawn = roundRowScale(locale, layout.scale, layout.result.w, vote);
        const wide = roundRowWidth(locale, drawn, vote, "linear");
        assert.ok(wide <= layout.result.w, `${w}×${h} ${locale}, vote ${vote}: ${wide} wide in ${layout.result.w}`);
        // Snapped glyphs may spend the pad beside the strip; at 320 tall the 10 pt floor leaves them more than that.
        if (h > 320) assert.ok(roundRowWidth(locale, drawn, vote) <= layout.result.w + layout.frame.pad, `${w}×${h} ${locale}, vote ${vote}: snapped glyphs leave the felt`);
        if (!vote) assert.equal(drawn, layout.scale, `${w}×${h} ${locale}: the result alone is drawn smaller`);
      }
    }
  }
});
