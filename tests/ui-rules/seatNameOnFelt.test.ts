// tests/ui-rules/seatNameOnFelt.test.ts — a side seat's name stands on the felt, clear of the rail's
// lit line, badge or none. The felt is a rounded rectangle stretched to the window, and its straight
// sides are short: a name above a side disc meets the corner's curve, not the straight edge.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { designScale } from "../../components/table/lampRig.ts";
import { RAIL_CLEAR } from "../../components/table/legibilityRing.ts";
import { RAIL_BAND, ringRect } from "../../components/table/rail.ts";
import { tableRects, type SeatBadgeState, type TableState } from "../../components/tableRects.ts";
import { PHONES } from "../e2e/helpers/phones.ts";
import { INSETS } from "../helpers/phoneTable.ts";

const PRO_MAX = { name: "iPhone 15 Pro Max", width: 932, height: 430 } as const;
const NAME = "BESNIK";
const BADGES: (SeatBadgeState | undefined)[] = [undefined, { kind: "vacated" }, { kind: "reconnecting", seconds: 60 }];

/** How far inside the felt a window point stands, negative outside it: the mockup's `ringPath` at `RAIL_BAND`, stretched. */
function depthInFelt(px: number, py: number, width: number, height: number): number {
  const { sx, sy } = designScale(width, height);
  const { x, y, w, h, r } = ringRect(RAIL_BAND);
  const [dx, dy] = [px / sx, py / sy];
  const cx = Math.min(Math.max(dx, x + r), x + w - r);
  const cy = Math.min(Math.max(dy, y + r), y + h - r);
  return (r - Math.hypot(dx - cx, dy - cy)) * sx;
}

describe("a side seat's name", () => {
  for (const phone of [...PHONES, PRO_MAX]) {
    for (const [inset, insets] of Object.entries(INSETS)) {
      test(`stands on the felt on ${phone.name} at ${inset}`, () => {
        for (const badge of BADGES) {
          const seat = { name: NAME, cards: 13, badge };
          const state: TableState = { seats: { top: seat, left: seat, right: seat }, hand: { cards: 13, onTurn: false, faceDown: false }, pile: 0, chips: { combo: [], turn: [] } };
          const { rects } = tableRects({ width: phone.width, height: phone.height, insets, locale: "it", state });
          for (const side of ["nameLeft", "nameRight"] as const) {
            const r = rects[side]!;
            const outer = side === "nameLeft" ? r.x - RAIL_CLEAR : r.x + r.w + RAIL_CLEAR;
            for (const row of [r.y, r.y + r.h]) {
              const depth = depthInFelt(outer, row, phone.width, phone.height);
              assert.ok(depth >= -1e-6, `${side} ${badge?.kind ?? "plain"}: ${RAIL_CLEAR} pt outboard of its outer corner, (${outer.toFixed(1)}, ${row.toFixed(1)}) is ${(-depth).toFixed(1)} pt off the felt`);
            }
          }
        }
      });
    }
  }
});
