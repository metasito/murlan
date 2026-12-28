// Layout math for StraightHand's card row (components/table/hand.tsx),
// extracted to components/handLayout.ts specifically so it is importable
// here — docs/agents/checks.md.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { CARD_H, CARD_W, handCardSize, INDEX_W, tableScale } from "../../components/cardFaceModel.ts";
import { computeTableFrame } from "../../components/tableFrame.ts";
import { PHONES } from "../e2e/helpers/phones.ts";
import { dealCards } from "../../lib/game/gameEngine.ts";
import { pressedAgain } from "../../components/table/handCarry.ts";
import { Motion, TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import {
  MAX_STEP_RATIO,
  MIN_STRIP_PT,
  movingStrips,
  minReadableStep,
  SELECT_TILT,
  selectTilt,
  cardUnder,
  restingOrigin,
  risen,
  computeHandLayout,
  handRoom,
  slotForCard,
  hitWidth,
  layoutHandRow,
  type HandStrips,
  gapsBetween,
  rippleMs,
} from "../../components/handLayout.ts";
import { HAND_ARC } from "../../components/tableArc.ts";

// A representative resolved card width — the pure layout math takes it as a
// parameter now that CARD_W itself is scale-derived; these tests exercise the
// math at one fixed width, same as before scale existed.
const CW = CARD_W(1);
const CH = CARD_H(1);
const CARD = { w: CW, h: CH };
const FLOOR = minReadableStep(CW);
const AT_REST = { raised: [], gone: [], lift: 16, tilt: 0, edge: 0 };

/** A level row of `n` cards stepping `step`, every card at rest. */
function flatRow(n: number, step: number): HandStrips {
  const ids = Array.from({ length: n }, (_, i) => `c${i}`);
  const lefts = ids.map((_, i) => i * step);
  const widths = ids.map((_, i) => hitWidth(i, lefts, CW));
  return {
    ids,
    lefts,
    widths,
    tops: ids.map(() => 0),
    rots: ids.map(() => 0),
  };
}

/** The card a press `x` along a level row, halfway down the cards, lands on. */
const cardAtX = (x: number, n: number, step: number) => cardUnder(flatRow(n, step), x, CH / 2, CARD, AT_REST);
/** The widest this card ever steps — see MAX_STEP_RATIO. */
const MAX_STEP_AT_CW = CW * MAX_STEP_RATIO;

const WIDTHS = [320, 375, 428, 500, 600, 700, 768, 900, 1024];
// Deal sizes per docs/GAME-RULES.md § Decisions: 4p up to 14, 3p up to 18, 2p 14 each.
const HAND_SIZES = Array.from({ length: 21 }, (_, i) => i + 1);

describe("computeHandLayout", () => {
  // The index column is what a strip has to show for the card to say what it is.
  test("the step floor is the card's own index column, and never under 16pt", () => {
    assert.equal(MIN_STRIP_PT, 16);
    for (const w of [CARD_W(0.5), CARD_W(0.82), CW, CARD_W(1.85)]) {
      assert.equal(minReadableStep(w), Math.max(w * INDEX_W, MIN_STRIP_PT));
    }
    assert.equal(minReadableStep(CARD_W(0.5)), MIN_STRIP_PT, "a small card does not take its strip under 16pt");
    assert.ok(FLOOR < CW);
  });

  // The step and the curve the cards are laid on have to agree about how wide
  // the hand is, so the cap is the arc's own ratio rather than a second number.
  test("MAX_STEP_RATIO is the hand arc's own step ratio", () => {
    assert.equal(MAX_STEP_RATIO, HAND_ARC.stepRatio);
    assert.ok(MAX_STEP_RATIO * CW > FLOOR);
  });

});

describe("handRoom", () => {
  const near = handCardSize(1, true, false);
  const far = handCardSize(1, false, false);
  const row = (n: number, size: typeof near, roomW: number, availW: number) =>
    layoutHandRow({ ids: Array.from({ length: n }, (_, i) => `c${i}`), size, roomW, availW, ceiling: Infinity });

  // A share keeps a hand that already steps a finger's width from spreading; one that does not
  // takes the whole window for it, never more than the finger asks.
  for (const availW of [304, 378, 548, 572, 636, 838]) {
    for (const n of [9, 13, 14, 18]) {
      test(`n=${n} availW=${availW}: under a finger's step, the near hand takes the window, less the keys' air while its strips stay wide`, () => {
        const roomW = availW * 0.7;
        const { step, totalW, scrollable } = row(n, near, roomW, availW);
        if (scrollable) return;
        if (step < Math.min(TOUCH_TARGET_MIN, near.w * MAX_STEP_RATIO) - 1e-9) {
          assert.ok(totalW <= availW + 1e-6 && totalW >= availW - 16 - 1e-6, `spans ${totalW} of ${availW} at step ${step}`);
          if (totalW < availW - 1e-6) assert.ok(step >= 38 - 1e-6, `leaves the keys ${availW - totalW} at step ${step}`);
          if (step > 38 + 1e-6) assert.ok(availW - totalW >= 16 - 1e-6, `leaves the keys only ${availW - totalW} at step ${step}`);
        } else {
          const need = Math.max(roomW * near.reach, TOUCH_TARGET_MIN * (n - 1) + near.w);
          assert.ok(totalW <= need + 1e-6, `spans ${totalW} past the ${need} the finger needs`);
        }
      });
    }
  }

  test("the far hand is the near one further away, its room scaled by the card", () => {
    for (const availW of [304, 548, 636]) {
      for (const n of [9, 13, 18]) {
        assert.ok(Math.abs(handRoom(n, availW * 0.7, far, availW) * (near.w / far.w) - handRoom(n, availW * 0.7, near, availW)) < 1e-6);
      }
    }
  });

  test("a card played never stretches a hand wider", () => {
    for (const availW of [304, 548, 636]) {
      for (const size of [near, far]) {
        let prev = Infinity;
        for (let n = 18; n >= 1; n--) {
          const room = handRoom(n, availW * 0.6, size, availW);
          assert.ok(room <= prev + 1e-9, `n=${n} gets ${room}, more than ${prev} with one card more`);
          prev = room;
        }
      }
    }
  });
});

describe("computeHandLayout, bounds", () => {

  test("n=0 and n=1 need no overlap math", () => {
    for (const availW of WIDTHS) {
      assert.deepEqual(computeHandLayout(0, availW, CW), { step: 0, totalW: CW, scrollable: false });
      assert.deepEqual(computeHandLayout(1, availW, CW), { step: 0, totalW: CW, scrollable: false });
    }
  });

  for (const availW of WIDTHS) {
    for (const n of HAND_SIZES) {
      test(`n=${n} availW=${availW}: never clipped, never below the readable step`, () => {
        const { step, totalW, scrollable } = computeHandLayout(n, availW, CW);

        // No negative offsets: every card's left edge (i * step) is >= 0.
        assert.ok(step >= 0, `step must not be negative (got ${step})`);
        const lastOffset = (n - 1) * step;
        assert.ok(lastOffset >= 0, `last card offset must not be negative (got ${lastOffset})`);

        // The corner must stay legible: step is always at least the derived
        // minimum once there is more than one card to overlap.
        if (n > 1) {
          assert.ok(
            step >= FLOOR,
            `step ${step} below FLOOR ${FLOOR} at n=${n} availW=${availW}`
          );
        }

        // totalW is internally consistent with step.
        assert.equal(totalW, step * (n - 1) + CW);

        // A hand fans out only so far, however much room it is given: past
        // this the cards stop overlapping and read as a row, not a hand.
        assert.ok(
          step <= MAX_STEP_AT_CW + 1e-9,
          `step ${step} exceeds the arc's own ${MAX_STEP_AT_CW} at n=${n} availW=${availW}`
        );

        if (scrollable) {
          // Only the fallback for a hand that genuinely cannot fit at the
          // index floor is allowed to exceed availW — and when it does,
          // the row must scroll, never clip: nothing here silently drops
          // below FLOOR to force a fit.
          assert.ok(totalW > availW, "scrollable must only trigger when the row truly cannot fit");
          assert.equal(step, FLOOR, "scrollable rows hold the step at the index floor");
        } else {
          // The common case: the whole hand fits, unclipped, inside availW.
          // Tolerate floating-point noise from the division in computeHandLayout
          // (e.g. 768.0000000000001) — a fraction of a pixel is not a clip.
          assert.ok(totalW <= availW + 1e-6, `totalW ${totalW} exceeds availW ${availW} without scrolling`);
        }
      });
    }
  }

  test("step degrades smoothly across the scrollable boundary (no jump)", () => {
    // At the exact width where a hand stops fitting, the step computed just
    // before and just after crossing into "scrollable" must be continuous —
    // the layout should not visibly jump as the hand grows by one card or
    // the screen shrinks by one pixel.
    const n = 20;
    let prevStep: number | null = null;
    for (let availW = 320; availW <= 1024; availW += 1) {
      const { step } = computeHandLayout(n, availW, CW);
      if (prevStep !== null) {
        assert.ok(Math.abs(step - prevStep) <= 1, `step jumped from ${prevStep} to ${step} at availW=${availW}`);
      }
      prevStep = step;
    }
  });

  test("more cards never increases the step for a fixed width", () => {
    // n=1 is special-cased to step=0 (no overlap math needed for a single
    // card), so monotonicity is only a meaningful property from n=2 up.
    const availW = 700;
    let prevStep = computeHandLayout(2, availW, CW).step;
    for (const n of HAND_SIZES.slice(1)) {
      const { step } = computeHandLayout(n, availW, CW);
      assert.ok(step <= prevStep + 1e-9, `step increased from ${prevStep} to ${step} going from fewer to more cards`);
      prevStep = step;
    }
  });

  test("a row past any real deal on a small device scrolls instead of clipping", () => {
    const { step, totalW, scrollable } = computeHandLayout(21, 320, CW);
    assert.equal(scrollable, true);
    assert.ok(step >= FLOOR);
    assert.ok(totalW > 320);
  });

  test("13-card hand (the pre-existing baseline) still fits without scrolling on a real device width", () => {
    const { totalW, scrollable } = computeHandLayout(13, 700, CW);
    assert.equal(scrollable, false);
    assert.ok(totalW <= 700);
  });

  // A hand overlaps far past half a card, so a card's geometric centre is
  // under its neighbour — which is where a click or tap resolves, and is what
  // silently froze two offline e2e games once hand cards started scaling with
  // the table. The fix is the tap strip (`hitWidth`, components/CardView.tsx),
  // not a wider step: what this file has to guarantee is that the strip a card
  // exposes shows the card's index in the first place.
  test("the strip a card exposes is never narrower than its index", () => {
    for (const cardW of [CARD_W(0.82), CARD_W(1), CARD_W(1.85)]) {
      for (const availW of [320, 511, 900, 1280]) {
        for (const n of [13, 14, 18, 21]) {
          const { step } = computeHandLayout(n, availW, cardW);
          assert.ok(
            step >= minReadableStep(cardW) - 1e-9,
            `exposed strip ${step} under ${minReadableStep(cardW)} at n=${n} cardW=${cardW} availW=${availW}`
          );
        }
      }
    }
  });

  // The hand is the same width whether it holds five cards or eighteen —
  // it compresses inside its share rather than reaching further for each card
  // added. Only the index floor may push it past that share.
  test("a full hand takes no more room than the share it is given", () => {
    const room = 500;
    for (let n = 2; n <= 21; n++) {
      const { step, totalW } = computeHandLayout(n, room, CW);
      if (step > FLOOR) {
        assert.ok(totalW <= room + 1e-9, `n=${n} spans ${totalW} of a ${room} share`);
      }
    }
  });
});

describe("a selected card's tilt", () => {
  test("tips by SELECT_TILT, and not at all under reduced motion", () => {
    assert.equal(selectTilt(false), SELECT_TILT);
    assert.equal(selectTilt(true), 0);
  });
});

describe("which card a tap belongs to", () => {
  const N = 14;
  const { step } = computeHandLayout(N, 600, CW);

  // The arc lays each slot out along a curve and projects it onto the row, so a strip's left drifts
  // from the step its neighbour's width is; the drift stays under this (0.08 px at most today).
  const ARC_DRIFT = 0.1;
  for (const phone of PHONES) {
    const scale = tableScale(phone);
    const frame = computeTableFrame({ width: phone.width, height: phone.height, insets: { top: 0, bottom: 0, left: 0, right: 0 }, scale });
    for (const seats of [2, 3, 4]) {
      const n = Math.max(...dealCards(seats).hands.map((h) => h.length));
      for (const onTurn of [false, true]) {
        test(`${phone.name}, ${seats} seats, ${onTurn ? "on" : "off"} turn: the strips tile the row, no overlap, no gap`, () => {
          const row = layoutHandRow({
            ids: Array.from({ length: n }, (_, i) => `c${i}`),
            size: handCardSize(scale, onTurn, false),
            roomW: frame.handRoomW,
            availW: frame.handAvailW,
            ceiling: Infinity,
          });
          const { lefts, widths } = row.strips;
          assert.equal(lefts.length, n);
          for (let i = 0; i < n - 1; i++) {
            assert.ok(Math.abs(lefts[i] + widths[i] - lefts[i + 1]) < ARC_DRIFT, `card ${i}'s strip ends at ${lefts[i] + widths[i]}, card ${i + 1}'s starts at ${lefts[i + 1]}`);
          }
          // The last card owns a whole card rather than a step, so the strips end exactly where the row does.
          assert.ok(Math.abs(lefts[n - 1] + widths[n - 1] - lefts[0] - (row.step * (n - 1) + row.size.w)) < 1e-9);
        });
      }
    }
  }

  test("a level row's strip edges belong to their own card", () => {
    let x = 0;
    for (let i = 0; i < N; i++) {
      assert.equal(cardAtX(x, N, step), i, `the left edge of card ${i} belongs to it`);
      const w = flatRow(N, step).widths[i];
      assert.equal(cardAtX(x + w - 1e-6, N, step), i, `the right edge of card ${i}'s strip belongs to it`);
      x += w;
    }
  });

  test("only the last card is as wide as it is drawn", () => {
    const lefts = Array.from({ length: N }, (_, i) => i * step);
    for (let i = 0; i < N - 1; i++) assert.ok(Math.abs(hitWidth(i, lefts, CW) - step) < 1e-9);
    assert.equal(hitWidth(N - 1, lefts, CW), CW);
  });

  test("a tap off either end belongs to no card", () => {
    assert.equal(cardAtX(-1, N, step), null);
    assert.equal(cardAtX(step * (N - 1) + CW, N, step), null);
  });

  test("a hand of one is the whole card", () => {
    const one = computeHandLayout(1, 600, CW);
    assert.equal(hitWidth(0, [0], CW), CW);
    assert.equal(cardAtX(0, 1, one.step), 0);
    assert.equal(cardAtX(CW - 1e-6, 1, one.step), 0);
    assert.equal(cardAtX(CW, 1, one.step), null);
  });

  test("the felt above a card's top edge is no card", () => {
    const row = flatRow(N, step);
    assert.equal(cardUnder(row, step / 2, 1, CARD, AT_REST), 0);
    assert.equal(cardUnder(row, step / 2, -1, CARD, AT_REST), null);
  });

  test("a raised card is hit where it is drawn, lifted and tipped", () => {
    const row = flatRow(N, step);
    const raised = { ...AT_REST, raised: ["c3"], tilt: SELECT_TILT };
    const x = 3 * step + step / 2;
    assert.equal(cardUnder(row, x, -AT_REST.lift / 2, CARD, AT_REST), null, "at rest the lift is felt");
    assert.equal(cardUnder(row, x, -AT_REST.lift / 2, CARD, raised), 3);
  });

  /** A hand of twelve laid out for the turn, and how each card stands before it has come nearer. */
  const coming = () => {
    const phone = { width: 844, height: 390 };
    const scale = tableScale(phone);
    const frame = computeTableFrame({ ...phone, insets: { top: 0, bottom: 0, left: 0, right: 0 }, scale });
    const ids = Array.from({ length: 12 }, (_, i) => `c${i}`);
    const [far, near] = [false, true].map((onTurn) =>
      layoutHandRow({ ids, size: handCardSize(scale, onTurn, false), roomW: frame.handRoomW, availW: frame.handAvailW, ceiling: Infinity })
    );
    const from = near.cards.map((c, i) => ({ dx: far.cards[i].restX - c.restX, dy: far.cards[i].restY - c.restY, s: far.size.w / near.size.w }));
    return { near, at: (k: number) => movingStrips(near.strips, from.map((f) => ({ from: f, k })), near.size) };
  };
  /** The middle of what is seen of card `i`, `up` over its own middle: from its left edge to the next one's. */
  const seen = (s: HandStrips, i: number, size: { w: number; h: number }, up: number) => {
    const edge = (j: number, side: -1 | 1) => {
      const by = s.scales?.[j] ?? 1;
      const rad = (s.rots[j] * Math.PI) / 180;
      return s.lefts[j] + (size.w * by) / 2 + (side * (size.w * by)) / 2 / Math.cos(rad) + up * Math.tan(rad);
    };
    const middle = s.tops[i] + (size.h * (s.scales?.[i] ?? 1)) / 2;
    return { x: (edge(i, -1) + (i === s.ids.length - 1 ? edge(i, 1) : edge(i + 1, -1))) / 2, y: middle - up };
  };

  test("while the hand comes nearer a press lands on the card seen under it", () => {
    const { near, at } = coming();
    for (const ms of [0, 60, 120, 200]) {
      const strips = at(1 - Math.min(1, ms / Motion.handResize));
      for (let i = 0; i < strips.ids.length; i++) {
        for (const up of [30, 0, -30]) {
          const { x, y } = seen(strips, i, near.size, up);
          assert.equal(cardUnder(strips, x, y, near.size, { ...AT_REST, lift: near.lift }), i, `card ${i}, ${up} up, at ${ms} ms`);
        }
      }
    }
  });

  test("beside a leaning card's edge a press is on the card seen there, chosen or not", () => {
    const { near } = coming();
    const { lefts, tops, rots } = near.strips;
    const i = 8;
    const rad = (rots[i + 1] * Math.PI) / 180;
    for (const up of [-25, 20]) {
      const edge = lefts[i + 1] + (near.size.w / 2) * (1 - 1 / Math.cos(rad)) + up * Math.tan(rad);
      const y = tops[i + 1] + near.size.h / 2 - up;
      for (const raised of [[], [`c${i}`]]) {
        const pose = { ...AT_REST, raised, lift: near.lift, tilt: SELECT_TILT };
        assert.equal(cardUnder(near.strips, edge - 0.5, y, near.size, pose), i, `${up} up, left of the edge`);
        assert.equal(cardUnder(near.strips, edge + 0.5, y, near.size, pose), i + 1, `${up} up, right of the edge`);
      }
    }
  });

  test("a chosen card keeps the place it rose from, which its tipping bares", () => {
    const { near } = coming();
    for (let i = 0; i < 12; i++) {
      for (const up of [-30, 0, 30]) {
        const { x, y } = seen(near.strips, i, near.size, up);
        for (const at of [x, near.strips.lefts[i] + (near.size.w / 2) * (1 - 1 / Math.cos((near.strips.rots[i] * Math.PI) / 180)) + up * Math.tan((near.strips.rots[i] * Math.PI) / 180) + 1]) {
          const pose = { ...AT_REST, raised: [`c${i}`], lift: near.lift, tilt: SELECT_TILT };
          assert.equal(cardUnder(near.strips, at, y, near.size, pose), i, `card ${i}, ${up} up, at ${at.toFixed(1)}`);
        }
      }
    }
  });

  test("a second press that has not moved is the first card's again, though the hand slid under it", () => {
    const { near, at } = coming();
    let slid = 0;
    for (let i = 0; i < 12; i++) {
      for (const from of [0, 60, 120]) {
        const [first, then] = [from, from + 200].map((ms) => at(1 - Math.min(1, ms / Motion.handResize)));
        const { x, y } = seen(first, i, near.size, 0);
        const edge = Math.min(x + 9, first.lefts[i] + first.widths[i] - 1);
        const was = { id: `c${i}`, x: edge, y, at: 1000, left: first.lefts[i] };
        if (cardUnder(then, edge, y, near.size, AT_REST) !== i) slid++;
        if (then.lefts[i] !== first.lefts[i]) assert.ok(pressedAgain(was, edge, y, 1200, then.lefts[i]), `card ${i} from ${from} ms`);
      }
    }
    assert.ok(slid > 0, "no card ever slid from under the finger");
    const was = { id: "c1", x: 100, y: 40, at: 1000, left: 80 };
    assert.ok(!pressedAgain(was, 100, 40, 1200, 80), "a hand that stood still is read as it stands");
    assert.ok(!pressedAgain(was, 118, 40, 1200, 60), "a finger that moved on chooses anew");
    assert.ok(!pressedAgain(was, 100, 40, 1600, 60), "and so does one that waited");
    assert.ok(!pressedAgain(was, 100, 40, 1200, undefined), "a card that has gone is not pressed");
  });

  test("the edge a chosen card wears is the card's", () => {
    const row = flatRow(N, step);
    const chosen = { ...AT_REST, raised: ["c0"], edge: 3 };
    assert.equal(cardUnder(row, -2, 0, CARD, chosen), 0);
    assert.equal(cardUnder(row, -4, 0, CARD, chosen), null);
    assert.equal(cardUnder(row, -2, 0, CARD, AT_REST), null, "none is worn at rest");
  });

  test("a card drawn elsewhere takes no tap", () => {
    assert.equal(cardUnder(flatRow(N, step), step / 2, CH / 2, CARD, { ...AT_REST, gone: ["c0"] }), null);
  });
});

test("a hand with cards out of it, and their slot held open anywhere along it, is no wider than the whole one", () => {
  for (const phone of PHONES) {
    const scale = tableScale(phone);
    const frame = computeTableFrame({ width: phone.width, height: phone.height, insets: { top: 0, bottom: 0, left: 0, right: 0 }, scale });
    for (const n of [5, 9, 13, 18]) for (const out of [1, 3]) {
      const ids = Array.from({ length: n }, (_, i) => `c${i}`);
      const at = { ids, size: handCardSize(scale, true, false), roomW: frame.handRoomW, availW: frame.handAvailW, ceiling: Infinity };
      const { gapW, totalW, width, cards, size } = layoutHandRow({ ...at, held: ids.slice(0, out) });
      const lefts = cards.map((c) => c.left + c.shift);
      for (let slot = 0; slot <= cards.length; slot++) {
        const drawn = lefts.map((x, i) => x + (i >= slot ? gapW / 2 : -gapW / 2) - (width - totalW) / 2);
        assert.ok(
          Math.min(...drawn) >= -0.5 && Math.max(...drawn) + size.w <= totalW + 0.5,
          `${phone.name}, ${n} cards, ${out} out at ${slot}: ${Math.min(...drawn).toFixed(1)} to ${(Math.max(...drawn) + size.w).toFixed(1)} of ${totalW.toFixed(1)}`
        );
      }
    }
  }
});

// The gap #650's arrival descends into. The row is stepped for the hand
// *including* the card still in the air, and the slot it is coming to is left
// empty — so the card lands in a space already waiting rather than over a fan
// that has not moved.
describe("risen", () => {
  test("a card comes out of the fan along its own length, whichever way it leans", () => {
    for (const rot of [-7, 0, 3]) {
      const { dx, dy } = risen(33, rot);
      assert.ok(Math.abs(Math.hypot(dx, dy) - 33) < 1e-9);
      assert.ok(Math.abs((Math.atan2(dx, -dy) * 180) / Math.PI - rot) < 1e-9);
    }
  });

  test("a finger finds a risen card where it is drawn", () => {
    const row: HandStrips = { ids: ["end"], lefts: [0], widths: [CARD.w], tops: [0], rots: [7] };
    const pose = { raised: ["end"], gone: [], lift: 60, tilt: 0, edge: 0 };
    const up = risen(pose.lift, 7);
    const rad = (7 * Math.PI) / 180;
    const under = (above: number) => {
      const from = CARD.h / 2 + above;
      return cardUnder(row, CARD.w / 2 + up.dx + from * Math.sin(rad), CARD.h / 2 + up.dy - from * Math.cos(rad), CARD, pose);
    };
    assert.equal(under(-1), 0, "just inside its top edge");
    assert.equal(under(1), null, "just over it");
  });
});

describe("restingOrigin", () => {
  test("reads only the axis asked for, each time it is asked", () => {
    const reads = { shift: 0, lift: 0, tilt: 0 };
    const place = { left: 0, bottom: 0, rot: 2, shift: 0, hitW: 24, restX: 10, restY: 20 };
    const o = restingOrigin(place, {
      shift: () => (reads.shift++, 3),
      lift: () => (reads.lift++, -4),
      tilt: () => (reads.tilt++, 5),
    });
    const up = risen(4, place.rot);
    assert.equal(o.x, 13 + up.dx);
    assert.deepEqual(reads, { shift: 1, lift: 1, tilt: 0 });
    assert.equal(o.y, 20 + up.dy);
    assert.equal(o.rot, 7);
    assert.deepEqual(reads, { shift: 1, lift: 2, tilt: 1 });
  });
});

describe("slotForCard", () => {
  test("nothing arriving leaves every card where it is", () => {
    for (let i = 0; i < 14; i++) assert.equal(slotForCard(i, undefined), i);
  });

  test("cards before the waiting slot are untouched", () => {
    for (let i = 0; i < 5; i++) assert.equal(slotForCard(i, 5), i);
  });

  test("cards from the waiting slot onward step past it", () => {
    for (let i = 5; i < 14; i++) assert.equal(slotForCard(i, 5), i + 1);
  });

  // The two ends of the row, where an off-by-one is a card drawn on top of its
  // neighbour rather than a gap in the middle.
  test("a card arriving at the low end pushes the whole hand along", () => {
    for (let i = 0; i < 14; i++) assert.equal(slotForCard(i, 0), i + 1);
  });

  test("a card arriving past the last card leaves the hand alone", () => {
    const n = 14;
    for (let i = 0; i < n; i++) assert.equal(slotForCard(i, n), i);
  });

  // The whole point: no two cards share a slot, and exactly one slot is free.
  test("every hand and every waiting slot leaves exactly one gap", () => {
    for (let n = 1; n <= 18; n++) {
      for (let gap = 0; gap <= n; gap++) {
        const taken = Array.from({ length: n }, (_, i) => slotForCard(i, gap));
        assert.equal(new Set(taken).size, n, `n=${n} gap=${gap}: two cards share a slot`);
        const free = Array.from({ length: n + 1 }, (_, s) => s).filter((s) => !taken.includes(s));
        assert.deepEqual(free, [gap], `n=${n} gap=${gap}: the free slot is not the one waiting`);
      }
    }
  });
});

/**
 * A card's strip carries the step of the hand it is in *now*. One holding the
 * hand's previous step is off by the difference between the two, and that error
 * accumulates along the row rather than staying with the card.
 *
 * Only the arithmetic can say so. A strip a few pixels narrow still contains
 * the centre of its own card's art by a wide margin, so a coordinate press
 * lands on the right card either way, and an element-aimed one cannot miss at
 * all. `tests/e2e/handTapStrips.spec.ts` is the other half, on the DOM's boxes.
 */
describe("a tap strip left at the previous hand's width", () => {
  /** Where the press goes: the middle of the strip the *current* hand draws. */
  const aimAt = (i: number, step: number) => i * step + step / 2;

  /** The first card whose own press the stale strips give to somebody else. */
  function firstMisrouted(n: number, room: number): number {
    const stale = computeHandLayout(n, room, CW).step;
    const fresh = computeHandLayout(n - 1, room, CW).step;
    for (let i = 0; i < n - 1; i++) {
      if (cardAtX(aimAt(i, fresh), n - 1, stale) !== i) return i;
    }
    return -1;
  }

  test("sends a press to the wrong card, further along the row each time", () => {
    // A full hand in a phone's share: the step is compressed, so playing a card
    // widens it and every later slot moves out from under its own strip.
    const room = 600;
    for (const n of [14, 18]) {
      const i = firstMisrouted(n, room);
      assert.notEqual(i, -1, `a hand of ${n} in ${room} never misroutes, so this proves nothing`);
      assert.ok(i > 0, "the first card cannot drift — it sits at the row's own origin");
    }
  });

  test("cannot, only where both hands land on the same stop", () => {
    // `FLOOR` holds both of these, and `cardW * MAX_STEP_RATIO`
    // both of those: the step the play would have moved is the step it already
    // had, so the stale strip is the fresh one and there is nothing to drift.
    assert.equal(firstMisrouted(19, 320), -1, "both against the index floor");
    assert.equal(firstMisrouted(13, 900), -1, "both against the widest step a card takes");
  });

  test("still does, where the stop holds only one of them", () => {
    // Being against a stop is not itself safety, and a fixture picked for
    // "clamped" rather than for "clamped on both sides" is green for a reason
    // it does not hold. Here the hand is on the floor and the hand it becomes
    // is just off it, and the difference accumulates along the row like any
    // other pair's.
    const room = CW + 16.95 * FLOOR;
    assert.equal(computeHandLayout(18, room, CW).step, FLOOR);
    assert.ok(computeHandLayout(17, room, CW).step > FLOOR);
    assert.notEqual(
      firstMisrouted(18, room),
      -1,
      "a step leaving a stop moves like any other, and the strips must move with it"
    );
  });
});

test("a hand closes from the gap outwards, whatever went, and opens the same way", () => {
  const waits = (was: string, now: string) => [...now].map((_, i) => rippleMs(i, gapsBetween([...was], [...now])));
  assert.deepEqual(waits("abcdef", "abdef"), [16, 0, 0, 16, 32]);
  assert.deepEqual(waits("abdef", "abcdef"), [16, 0, 0, 16, 32, 48]);
  assert.deepEqual(waits("abcdef", "abef"), [16, 0, 0, 16]);
  assert.deepEqual(waits("abcdef", "badcef"), [null, null, null, null, null, null]);
  assert.ok(Math.max(...waits("abcdefghijklmnopqr", "bcdefghijklmnopqr").map(Number)) <= 96);
});
