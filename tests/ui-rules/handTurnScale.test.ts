// tests/ui-rules/handTurnScale.test.ts — the hand comes closer on the viewer's own turn.
//
// Two sizes, both real layout (`components/table/hand.tsx` picks between them
// from `isMyTurn`); the transform only carries the change and is 1 at rest.
// That makes what the hand *is* at each size pure geometry, which is what this
// file checks. What only a browser can see — that the near hand is still
// centred, still cropped by the bottom edge, and actually renders bigger — is
// tests/e2e/handParity.spec.ts.
//
// The share the row aims at grows with the card, so the fan opens instead of
// overlapping harder at a larger size. Three things have to survive that:
//
//   · the exposed strip stays a finger wide at BOTH sizes, on-turn included —
//     the size the player is holding while they choose a card;
//   · neither size reaches PASSA or GIOCA, which the row's own air separates
//     it from;
//   · a hand that fits without scrolling off turn still does on it — the
//     scroll fallback is for a full deal on a small phone, not for a turn.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  CARD_H,
  FIELD_SCALE,
  handCardSize,
  HAND_NEAR_RATIO,
  HAND_SCALE,
  HAND_SCALE_ON_TURN,
  tableScale,
} from "../../components/cardFaceModel.ts";
import { HAND_ZONE_GAP, handRowHeadroom } from "../../components/seatLayout.ts";
import { PILE_HAND_GAP } from "../../components/tableLayout.ts";
import { INSETS, phoneTable } from "../helpers/phoneTable.ts";
import { computeTableFrame } from "../../components/tableFrame.ts";
import { chosenLift, handStepFloor, LIFT_SHARE, layoutHandRow, MIN_STRIP_PT, minReadableStep } from "../../components/handLayout.ts";
import { PHONES } from "../e2e/helpers/phones.ts";
import { dealCards } from "../../lib/game/gameEngine.ts";

/** The biggest hand each seat count deals, from the engine rather than restated. */
const DEALS = ([2, 3, 4] as const).map((seats) => ({
  seats,
  n: Math.max(...dealCards(seats).hands.map((h) => h.length)),
}));

/**
 * How close to PASSA and GIOCA the row may come, as a share of the air between
 * them. The row is centred in that air, so a fan that spent all of it would be
 * touching both buttons.
 */
const GAP_HEADROOM = 0.5;

/** A strip is the step projected onto the arc, so it runs a fraction of a point under the step. */
const STRIP_ARC_SLACK = 0.2;

/** A landscape size between the smallest of `PHONES` and the next, which `PHONES` itself does not sample. */
const SE_SECOND_GEN = { name: "iPhone SE 2nd gen", width: 667, height: 375 } as const;

describe("the hand's two sizes", () => {
  test("a hand card is bigger than a field card, and bigger still on your own turn", () => {
    assert.ok(HAND_SCALE > FIELD_SCALE, `hand ${HAND_SCALE} is not above field ${FIELD_SCALE}`);
    assert.ok(
      HAND_SCALE_ON_TURN > HAND_SCALE,
      `on turn ${HAND_SCALE_ON_TURN} is not above off turn ${HAND_SCALE}`
    );
    assert.equal(HAND_NEAR_RATIO, HAND_SCALE_ON_TURN / HAND_SCALE);
  });

  // Big enough to read as the hand being picked up, small enough that three
  // turns a round of it is not the table breathing at the player.
  test("the two sizes are a step apart, not a jump", () => {
    const pct = ((HAND_NEAR_RATIO - 1) * 100).toFixed(1);
    assert.ok(HAND_NEAR_RATIO > 1.05, `a ${pct}% move will not read as anything`);
    assert.ok(HAND_NEAR_RATIO < 1.2, `a ${pct}% move is a lurch, not a lean`);
  });

  for (const phone of [...PHONES, SE_SECOND_GEN]) {
    const scale = tableScale(phone);
    const frame = computeTableFrame({
      width: phone.width,
      height: phone.height,
      insets: { top: 0, bottom: 0, left: 0, right: 0 },
      scale,
    });
    const gap = HAND_ZONE_GAP * scale;
    for (const { seats, n } of DEALS) {
      const [off, on] = [false, true].map((onTurn) =>
        layoutHandRow({
          ids: Array.from({ length: n }, (_, i) => `c${i}`),
          size: handCardSize(scale, onTurn, false),
          roomW: frame.handRoomW,
          availW: frame.handAvailW,
          bottomPad: frame.bottomPad,
          ceiling: Infinity,
        })
      );
      for (const [onTurn, { step, totalW, cards }] of [[false, off], [true, on]] as const) {
        const where = `${phone.name}, ${seats} seats, ${onTurn ? "on" : "off"} turn`;

        test(`${where}: the exposed strip still shows the card's index`, () => {
          const floor = minReadableStep(handCardSize(scale, onTurn, false).w);
          assert.ok(step >= floor - 1e-9, `step ${step.toFixed(1)} is under the ${floor.toFixed(1)}px index`);
        });

        test(`${where}: no strip a finger gets is under ${MIN_STRIP_PT}pt`, () => {
          const narrowest = Math.min(...cards.map((c) => c.hitW));
          assert.ok(narrowest >= MIN_STRIP_PT - STRIP_ARC_SLACK, `a strip is ${narrowest.toFixed(2)}pt`);
        });

        test(`${where}: the row keeps clear of the action buttons`, () => {
          // Past `availW` the pan's window is the edge.
          const width = Math.min(totalW, frame.handAvailW);
          const ceiling = frame.handAvailW + gap * 2 * GAP_HEADROOM;
          assert.ok(
            width < ceiling,
            `the row spans ${width.toFixed(1)}px, past the ${ceiling.toFixed(1)}px it may reach`
          );
        });
      }

      // The scroll fallback exists for a full deal on a small phone. A hand
      // that fits at rest must not start scrolling for the turn coming round.
      test(`${phone.name}, ${seats} seats: coming closer does not start a scroll`, () => {
        if (!off.scrollable) {
          assert.equal(on.scrollable, false, "the near hand scrolls where the far one did not");
        }
      });

      // The point of the larger size: not just bigger cards, but the fan
      // opening with them. Where the row is not already pressed against the
      // window or the index floor, the gap between two cards has to grow.
      test(`${phone.name}, ${seats} seats: the fan opens, it does not just overlap harder`, () => {
        if (off.totalW < frame.handAvailW - 1e-6 && !off.scrollable) {
          assert.ok(
            on.step > off.step,
            `step went ${off.step.toFixed(1)} -> ${on.step.toFixed(1)} as the hand came closer`
          );
        }
      });
    }
  }
});

// A row scrolls, and so loses its end cards past the window's edges, only when the index floor
// leaves it no other choice. The 667x375 phone is not in PHONES; there the near hand once reached
// past a window the far one fitted.
describe("a hand the window can hold at its index floor is never cut by it", () => {
  const VIEWPORTS = [...PHONES, SE_SECOND_GEN];
  const MOST = Math.max(...([2, 3, 4] as const).flatMap((seats) => dealCards(seats).hands.map((h) => h.length)));
  for (const phone of VIEWPORTS) {
    const table = phoneTable(phone.width, phone.height);
    const { frame } = table;
    for (const onTurn of [false, true]) {
      const size = handCardSize(table.scale, onTurn, false);
      test(`${phone.name} ${phone.width}x${phone.height}, ${onTurn ? "on" : "off"} turn`, () => {
        const cut: number[] = [];
        for (let n = 2; n <= MOST; n++) {
          const fits = (frame.handAvailW - size.w) / (n - 1) >= handStepFloor(size);
          const row = layoutHandRow({
            ids: Array.from({ length: n }, (_, i) => `c${i}`),
            size,
            roomW: frame.handRoomW,
            availW: frame.handAvailW,
            bottomPad: frame.bottomPad,
            ceiling: table.handCeiling,
          });
          if (fits && row.scrollable) cut.push(n);
        }
        assert.deepEqual(cut, [], "hands that fit at the index floor but scroll past the window");
      });
    }
  }
});

describe("a chosen card on your own turn", () => {
  const PRO_MAX = { name: "iPhone 15 Pro Max", width: 932, height: 430 } as const;
  const MINI = { name: "iPhone 13 mini", width: 812, height: 375 } as const;
  const HOME_BUTTON: readonly string[] = [PHONES[0].name, SE_SECOND_GEN.name];
  for (const phone of [...PHONES, SE_SECOND_GEN, MINI, PRO_MAX]) {
    for (const [inset, insets] of Object.entries(INSETS)) {
      if (HOME_BUTTON.includes(phone.name) && insets.bottom > 0) continue;
      test(`clears the pile's foot on ${phone.name} at ${inset}, and still rises`, () => {
        const table = phoneTable(phone.width, phone.height, insets);
        const size = handCardSize(table.scale, true, false);
        const zoneMid = table.handZone.y + table.handZone.h / 2;
        const pileFoot = table.anchors.pile.y + CARD_H(table.scale * FIELD_SCALE) / 2;
        for (const { n } of [...DEALS, { n: 1 }]) {
          const ids = Array.from({ length: n }, (_, i) => `c${i}`);
          const row = layoutHandRow({ ids, size, roomW: table.frame.handRoomW, availW: table.handWindow.w, bottomPad: table.frame.bottomPad, ceiling: table.handCeiling });
          const top = Math.min(...row.cards.map((c) => zoneMid + c.restY - size.h / 2)) - row.lift - row.tiltOverhang;
          const what = `${n} cards: top ${top.toFixed(1)}, pile foot ${pileFoot.toFixed(1)}, lift ${row.lift.toFixed(1)}`;
          assert.ok(top - pileFoot >= PILE_HAND_GAP * table.scale - 1e-9, what);
          // Any inset moves the zone up and leaves a full hand 6-9 pt under the pile: there the rise is what the pile allows, no less than the old floor.
          const least = inset !== "0/0" ? handRowHeadroom(size.h) / 3 : 0.1 * size.h;
          assert.ok(row.lift >= least, `${what}: rises only ${row.lift.toFixed(1)}, least ${least.toFixed(1)}`);
          assert.ok(top >= table.chipsBottom, `${what}: reaches the chips`);
        }
      });
    }
  }
});

/** The rise before it grew with the room: a fixed 16/90 of the card. */
const OLD_LIFT_SHARE = 16 / 90;

describe("how far a chosen card rises", () => {
  const SIZES = [...PHONES, SE_SECOND_GEN, { name: "iPhone 15 Pro Max", width: 932, height: 430 }, { name: "iPad", width: 1024, height: 768 }];
  const rowAt = (width: number, height: number, n: number, ceiling?: number) => {
    const table = phoneTable(width, height);
    const size = handCardSize(table.scale, true, false);
    const row = layoutHandRow({
      ids: Array.from({ length: n }, (_, i) => `c${i}`),
      size,
      roomW: table.frame.handRoomW,
      availW: table.handWindow.w,
      bottomPad: table.frame.bottomPad,
      ceiling: ceiling ?? table.handCeiling,
    });
    return { row, size, table };
  };
  for (const phone of SIZES) {
    test(`${phone.name} ${phone.width}x${phone.height}: a lone card rises well past the old headroom`, () => {
      const { row, size } = rowAt(phone.width, phone.height, 1);
      assert.ok(row.lift > size.h * OLD_LIFT_SHARE * 1.5, `lift ${row.lift.toFixed(1)}`);
    });
    test(`${phone.name} ${phone.width}x${phone.height}: the rise never shrinks as the room grows`, () => {
      let last = -Infinity;
      for (let ceiling = -20; ceiling <= 400; ceiling += 5) {
        const { row } = rowAt(phone.width, phone.height, 13, ceiling);
        assert.ok(row.lift >= last - 1e-9 && row.lift >= 0, `ceiling ${ceiling}: ${row.lift} after ${last}`);
        last = row.lift;
      }
    });
  }
  for (const phone of [PHONES[0], SE_SECOND_GEN, { name: "iPad", width: 1024, height: 768 }]) {
    test(`${phone.name}: a full four-seat hand rises more than the old headroom`, () => {
      const { row, size } = rowAt(phone.width, phone.height, 13);
      assert.ok(row.lift > size.h * OLD_LIFT_SHARE * 1.2, `lift ${row.lift.toFixed(1)}`);
    });
  }
});

test("chosenLift: the share of the card where there is room, what room there is where there is less, never below nothing", () => {
  assert.equal(chosenLift(100, Infinity), 100 * LIFT_SHARE);
  assert.equal(chosenLift(100, 1000), 100 * LIFT_SHARE);
  assert.equal(chosenLift(100, 12), 12);
  assert.equal(chosenLift(100, 0), 0);
  assert.equal(chosenLift(100, -5), 0);
});
