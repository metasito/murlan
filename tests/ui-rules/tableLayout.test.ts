// Where the table puts its seats, its pile, its float and its box, from one window and safe area.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { CARD_H, CARD_W, FIELD_SCALE, HAND_SCALE, handCardSize } from "../../components/cardFaceModel.ts";
import { chosenLift, layoutHandRow } from "../../components/handLayout.ts";
import { PHONES } from "../e2e/helpers/phones.ts";
import { drawnFanBounds, fanCorners, fanPoint } from "../../components/fanGeometry.ts";
import type { CardFrom } from "../../components/flightPose.ts";
import { FAN_CARD_SCALE } from "../../components/impact.ts";
import {
  arrangeOpponents,
  CHIP_H,
  HAND_ZONE_GAP,
  HAND_ZONE_H,
  handVisibleH,
  KEY_ASPECT,
  SEAT_RING,
  type FlyDirection,
  type OpponentSide,
} from "../../components/seatLayout.ts";
import { readExchangeLegs } from "../../components/table/exchangeModel.ts";
import { readThrownPlay } from "../../components/table/throws.ts";
import { topBandHeight } from "../../components/tableFrame.ts";
import { noticeBox, tableNoteKind, type TurnPillSays } from "../../components/table/noticeModel.ts";
import { noticeWidth, type NoticeContent } from "../../components/table/noticeWidth.ts";
import { SUPPORTED_LOCALES } from "../../shared/i18n.ts";
import { transportPlan, MIN_SCRUB_W } from "../../components/replayDock.ts";
import { pileSlots } from "../../components/flightPose.ts";
import { ownSlotFrom, PILE_HAND_GAP, PILE_MIN_H, seatLines, tableLayout, WIDEST_DEAL, type Delta, type TableLayout } from "../../components/tableLayout.ts";
import { dealCards, type Card, type Combination, type Player } from "../../lib/game/gameEngine.ts";
import { phoneTable } from "../helpers/phoneTable.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };
const DIRS = ["top", "bottom", "left", "right"] as const;
const SIDES = ["top", "left", "right"] as const satisfies readonly OpponentSide[];

describe("the design's table, on its own window", () => {
  const l = tableLayout({ width: 844, height: 390, insets: NO_INSETS });
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 1, `${what}: ${a}, the design draws ${b}`);

  test("the rim, the seats and the hands on the cloth", () => {
    const [rim, a] = [l.rim, l.anchors];
    near(rim.x, 134, "rim left");
    near(rim.x + rim.w, 710, "rim right");
    near(rim.y, 68, "rim top");
    assert.ok(rim.y + rim.h >= 390, "the table runs off the window's foot");
    near(a.top.x, 422, "top seat x");
    near(a.top.y, 38, "top seat y");
    near(a.left.x, 90, "left seat x");
    near(a.right.x, 754, "right seat x");
    near(a.left.y, 178, "side seats y");
    assert.deepEqual(SIDES.map((dir) => l.seats[dir].w), [46, 64, 64]);
  });

  test("the bar, the corner keys and the score share one row and one margin", () => {
    near(l.corners.menu.x + l.corners.menu.w / 2, 47 + 20, "menu key");
    near(l.bar.x, 97, "bar left");
    assert.ok(l.bar.x + l.bar.w <= 385, `the bar runs to ${l.bar.x + l.bar.w}, past 385`);
    near(l.pill.right, 844 - 47, "score right");
    for (const y of [l.bar.y, l.pill.top]) near(y, 14, "row top");
  });

  test("the keys are 78 by 64, on the margin and 20 over the foot", () => {
    const { passa, gioca } = l.buttons;
    assert.deepEqual([passa, gioca].map((k) => [k.w, k.h]), [[78, 64], [78, 64]]);
    near(passa.x, 47, "Passa");
    near(gioca.x + gioca.w, 844 - 47, "Gioca");
    near(390 - passa.y - passa.h, 20, "foot");
  });
});

describe("anchors", () => {
  const at = (scale = 1) => tableLayout({ width: 800 * scale, height: 390 * scale, insets: NO_INSETS });
  const base = at();

  test("the top seat, the pile and the hand share the window's centre line; the side seats mirror", () => {
    const a = base.anchors;
    assert.deepEqual([a.top.x, a.pile.x, a.bottom.x], [400, 400, 400]);
    assert.ok(Math.abs(a.left.x + a.right.x - 800) < 1e-9);
    assert.equal(a.left.y, a.right.y);
    assert.equal(a.bottom.y, 390 - base.handZoneH / 2);
  });

  test("each medal stands on its seat's point", () => {
    for (const dir of SIDES) {
      const m = base.seats[dir];
      assert.deepEqual({ x: m.x + m.w / 2, y: m.y + m.h / 2 }, base.anchors[dir], dir);
    }
  });

  test("the hand zone is taken from the hand card, and each seat's point from the anchors", () => {
    assert.equal(base.handCardH, CARD_H(HAND_SCALE));
    assert.equal(base.handZoneH, HAND_ZONE_H(base.handCardH));
    for (const dir of DIRS) {
      const a = base.anchors;
      assert.deepEqual(base.seatPoint(dir), { dx: a[dir].x - a.pile.x, dy: a[dir].y - a.pile.y }, dir);
    }
  });
});

test("seats stand outside the rim and every hand they hold on the cloth, at every window", () => {
  for (const { width, height } of WINDOWS)
    for (const [name, insets] of Object.entries(INSETS)) {
      const l = phoneTable(width, height, insets);
      const { rim, seats, furniture: u } = l;
      const what = `${width}×${height} at ${name}`;
      assert.ok(seats.top.y + seats.top.h <= rim.y + 1e-6, `${what}: the top medal stands on the rim`);
      assert.ok(seats.left.x + seats.left.w <= rim.x + 1e-6, `${what}: the left medal stands on the rim`);
      assert.ok(seats.right.x >= rim.x + rim.w - 1e-6, `${what}: the right medal stands on the rim`);
      for (const dir of SIDES) {
        assert.ok(seats[dir].x - SEAT_RING * u >= 0 && seats[dir].x + seats[dir].w + SEAT_RING * u <= width, `${what}: the ${dir} ring leaves the window`);
        for (const n of [1, 5, 13, WIDEST_DEAL])
          for (const [x, y] of fanCorners(l.seatPoint(dir), dir, n, l.scale).flat()) {
            const at = { x: l.anchors.pile.x + x, y: l.anchors.pile.y + y };
            assert.ok(at.x >= rim.x && at.x <= rim.x + rim.w && at.y >= rim.y, `${what}: the ${dir} hand of ${n} leaves the table at ${at.x},${at.y}`);
          }
      }
    }
});

test("a seat's two lines keep to the window, and the top seat's end short of the score", () => {
  for (const { width, height } of WINDOWS)
    for (const [name, insets] of Object.entries(INSETS)) {
      const l = phoneTable(width, height, insets);
      const score = l.pill.right - 190 * l.pill.scale;
      for (const dir of SIDES) {
        const { name: who, mark } = seatLines(l, dir, score);
        assert.ok(mark.y > who.y, `${dir}: the mark stands under the name`);
        for (const line of [who, mark]) assert.ok(line.left >= 0 && line.right <= width && line.right > line.left, `${width}×${height} at ${name}, ${dir}: ${line.left} to ${line.right}`);
        if (dir === "top") for (const line of [who, mark]) assert.ok(line.right <= score, `${width}×${height} at ${name}: the top seat's words reach the score`);
      }
    }
});

const VIEWPORTS = [
  [568, 320],
  [844, 390],
  [956, 440],
  [1112, 834],
  [1366, 1024],
] as const;

describe("the table's box and its chip row", () => {
  for (const [width, height] of VIEWPORTS) {
    for (const [name, insets] of Object.entries(INSETS)) {
      test(`${width}×${height} at ${name}`, () => {
        const l = phoneTable(width, height, insets);
        assert.equal(l.tableBox.bottom, l.frame.surplus);
        assert.deepEqual(
          [l.tableBox.left, l.tableBox.top, l.tableBox.right],
          [l.frame.tableLeft, l.frame.tableTop, l.frame.tableRight]
        );
        assert.equal(l.chipsBottom, l.bar.y + l.bar.h + l.frame.pad);
      });
    }
  }
});

test("the bar says whose turn it is on its left and the last play on its right, or one sentence over both, clear of the top seat", () => {
  for (const { width, height } of WINDOWS) {
    for (const [name, insets] of Object.entries(INSETS)) {
      const l = phoneTable(width, height, insets);
      const what = `${width}×${height} at ${name}`;
      const [turn, sentence] = [l.turnPill("turn"), l.turnPill("sentence")];
      assert.deepEqual([turn.x, turn.y, sentence.x, sentence.y], [l.bar.x, l.bar.y, l.bar.x, l.bar.y], what);
      assert.ok(turn.x >= l.corners.menu.x + l.corners.menu.w, `${what}: the bar meets the menu key`);
      assert.equal(l.lastPlay.x, turn.x + turn.w, `${what}: the halves meet`);
      for (const box of [sentence, l.lastPlay]) assert.ok(Math.abs(box.x + box.w - (l.bar.x + l.bar.w)) < 1e-6, `${what}: a half ends short of the bar`);
      assert.ok(l.bar.x + l.bar.w <= l.seats.top.x - SEAT_RING * l.furniture + 1e-6, `${what}: the bar reaches the top seat's ring`);
    }
  }
});

test("the pile stands halfway between the top hand's foot and the viewer's own, or a little higher for the carved suit", () => {
  for (const [width, height] of [[667, 375], [844, 390], [932, 430], [1024, 768], [1440, 900]] as const) {
    const l = phoneTable(width, height, NO_INSETS);
    const above = l.anchors.pile.y - l.midBand.y;
    const below = l.handWindow.y + l.handWindow.h - handVisibleH(l.handCardH) - l.anchors.pile.y;
    assert.ok(above <= below + 1e-6, `${width}×${height}: the pile stands ${above} under the top hand and ${below} over the viewer's`);
    assert.ok(above >= 0.5 * below, `${width}×${height}: the pile is pushed up, ${above} under the top hand and ${below} over the viewer's`);
  }
});

test("the float slot is the mockup's .floatchip on its own stage: centred on the table, its top at 300", () => {
  const l = phoneTable(874, 402);
  assert.ok(Math.abs(l.anchors.pile.x - 437) <= 0.5);
  assert.ok(Math.abs(l.floatTop - 300) <= 0.5, `y ${l.floatTop}`);
});

test("the float clears the resting hand by the same gap whatever the safe area", () => {
  for (const [width, height] of [[874, 402], [568, 320], [932, 430]]) {
    const gaps = Object.entries(INSETS).map(([name, insets]) => {
      const l = phoneTable(width, height, insets);
      const cardTop = height - l.frame.surplus - l.frame.bottomPad - handVisibleH(l.handCardH);
      return { name, gap: cardTop - (l.floatTop + CHIP_H(l.scale)) };
    });
    for (const { name, gap } of gaps) {
      assert.ok(gap > 0, `${width}×${height} at ${name}: the float overlaps the hand by ${-gap}`);
      assert.ok(Math.abs(gap - gaps[0].gap) < 1e-9, `${width}×${height} at ${name}: gap ${gap} against ${gaps[0].gap}`);
    }
  }
});

test("the give's ask stands clear of a picked card's lift, and on the table below the chips, whatever the safe area", () => {
  for (const [width, height] of [[874, 402], [568, 320], [667, 375], [932, 430]]) {
    for (const [name, insets] of Object.entries(INSETS)) {
      const l = phoneTable(width, height, insets);
      const size = handCardSize(l.scale, true, false);
      const zoneMid = l.handZone.y + l.handZone.h / 2;
      const liftedTop = Math.min(
        ...([2, 3, 4] as const).flatMap((seats) => dealCards(seats).hands.map((h) => h.length)).map((n) => {
          const row = layoutHandRow({ ids: Array.from({ length: n }, (_, i) => `c${i}`), size, roomW: l.frame.handRoomW, availW: l.handWindow.w, ceiling: l.handCeiling });
          return Math.min(...row.cards.map((c) => zoneMid + c.restY - size.h / 2)) - row.lift - row.tiltOverhang;
        })
      );
      const foot = height - l.givePromptBottom;
      const askH = noticeBox("passFloat", l.scale).height ?? CHIP_H(l.scale);
      assert.ok(liftedTop - foot > 0, `${width}×${height} at ${name}: the ask overlaps a lifted card by ${foot - liftedTop}`);
      assert.ok(l.pileNote.top - foot > 0, `${width}×${height} at ${name}: the ask overlaps the pile note`);
      assert.ok(foot - askH - l.chipsBottom > 0, `${width}×${height} at ${name}: the ask of height ${askH} reaches into the chips`);
    }
  }
});

/** The arc's solver moves a hand's reach by this much between counts on its plateau. */
const REACH_NOISE = 0.25;

test("a chosen card rises its whole lift wherever the middle band has room, and the room left where it has not", () => {
  let least = Infinity;
  for (const { width, height } of WINDOWS) {
    for (const [name, insets] of Object.entries(INSETS)) {
      const l = phoneTable(width, height, insets);
      const size = handCardSize(l.scale, true, false);
      const what = `${width}×${height} at ${name}`;
      const handFloor = l.handWindow.y + l.handWindow.h;
      const pileFoot = l.anchors.pile.y + CARD_H(l.scale * FIELD_SCALE) / 2 + PILE_HAND_GAP * l.scale;
      const full = chosenLift(size.h, Infinity);
      const atBandTop = l.anchors.pile.y <= l.midBand.y + Math.max(PILE_MIN_H, CARD_H(l.scale * FIELD_SCALE)) / 2 + 1e-6;
      for (const n of [13, WIDEST_DEAL]) {
        const row = layoutHandRow({ ids: Array.from({ length: n }, (_, i) => `c${i}`), size, roomW: l.frame.handRoomW, availW: l.handWindow.w, ceiling: l.handCeiling });
        least = Math.min(least, row.lift / full);
        if (!atBandTop) assert.ok(row.lift >= full - REACH_NOISE, `${what}, ${n} cards: the lift is ${row.lift} of ${full} with the pile clear of the band's top`);
        assert.ok(handFloor - row.reach - row.lift >= pileFoot - REACH_NOISE, `${what}, ${n} cards: a lifted card reaches ${pileFoot - (handFloor - row.reach - row.lift)} into the pile`);
      }
      assert.ok(l.pile.y >= l.midBand.y - 1e-6, `${what}: the pile box rises above the middle band`);
    }
  }
  assert.ok(least >= 0.5, `the least lift across the matrix is ${least} of the whole`);
});

test("the widest deal the table is laid out for is the widest the engine deals", () => {
  assert.equal(WIDEST_DEAL, Math.max(...([2, 3, 4] as const).map((seats) => Math.max(...dealCards(seats).hands.map((h) => h.length)))));
});

describe("the replay dock", () => {
  const DOCK_WINDOWS = [[568, 320], [667, 375], [844, 390], [956, 440], [1112, 834]] as const;
  for (const [width, height] of DOCK_WINDOWS) {
    test(`${width}×${height}: below the pile, clear of every side seat, and the scrub bar keeps its width`, () => {
      const l = phoneTable(width, height, NO_INSETS);
      const pileBottom = l.anchors.pile.y + CARD_H(l.scale * FIELD_SCALE) / 2;
      assert.ok(l.dock.y >= pileBottom - 1e-6, `the dock starts ${pileBottom - l.dock.y} above the pile's foot`);
      const size = handCardSize(l.scale, false, true);
      const watched = layoutHandRow({ ids: Array.from({ length: WIDEST_DEAL }, (_, n) => String(n)), size, roomW: l.frame.handRoomW, availW: l.handWindow.w, ceiling: Infinity });
      const over = l.handZone.y + l.handZone.h - watched.reach - (l.dock.y + l.dock.h);
      assert.ok(Math.abs(over - PILE_HAND_GAP * l.scale) < 1e-6, `the dock stands ${over} above the watched hand`);
      for (const side of ["left", "right"] as const) {
        const seat = l.seats[side];
        const apart = l.dock.y >= seat.y + seat.h || l.dock.y + l.dock.h <= seat.y;
        assert.ok(apart, `the dock overlaps the ${side} seat`);
      }
      assert.ok(l.dock.y >= l.topBand.y + l.topBand.h - 1e-6, "the dock is clear of the top seat's band");
      assert.ok(transportPlan(l.dock.w).scrubW >= MIN_SCRUB_W, `the scrub bar is ${transportPlan(l.dock.w).scrubW} wide`);
    });
  }
});

test("the dock clears the pile's cards at every turn pileSlots gives them, up to the widest play", () => {
  for (const [width, height] of [[568, 320], [667, 375], [844, 390], [956, 440], [1112, 834]] as const) {
    const l = phoneTable(width, height, NO_INSETS);
    const [w, h] = [CARD_W(l.scale * FIELD_SCALE), CARD_H(l.scale * FIELD_SCALE)];
    for (let n = 1; n <= WIDEST_DEAL; n++) {
      for (const slot of pileSlots(n, w, l.frame.fieldRoomW, h)) {
        const r = (slot.rot * Math.PI) / 180;
        const foot = l.anchors.pile.y + slot.y + (h * Math.cos(r) + w * Math.abs(Math.sin(r))) / 2;
        assert.ok(l.dock.y >= foot - 1e-6, `${width}×${height}, ${n} cards: a card's corner reaches ${foot - l.dock.y} into the dock`);
      }
    }
  }
});

test("the pile box stays inside the middle band at every window and safe area", () => {
  for (const { width, height } of WINDOWS) {
    for (const [name, insets] of Object.entries(INSETS)) {
      const l = phoneTable(width, height, insets);
      const what = `${width}×${height} at ${name}`;
      assert.ok(l.pile.y >= l.midBand.y - 1e-6, `${what}: the pile box rises ${l.midBand.y - l.pile.y} above the middle band`);
      assert.ok(l.pileBand.h >= PILE_MIN_H - 1e-6, `${what}: the pile band is ${l.pileBand.h} tall`);
    }
  }
});

describe("ownSlotFrom", () => {
  const origin = { dx: 12, dy: 140 };

  test("a card the hand drew starts at its own slot, moved from the hand's centre to the pile's", () => {
    assert.deepEqual(ownSlotFrom(origin, { x: -40, y: -6, rot: 4, scale: 1.1 }), { x: -28, y: 134, rot: 4, scale: 1.1 });
  });

  test("a card the hand never drew starts at the seat's point, upright, at the hand's size", () => {
    assert.deepEqual(ownSlotFrom(origin, undefined), { x: 12, y: 140, rot: 0, scale: HAND_SCALE / FIELD_SCALE });
  });
});

// `layout.anchors` is the only anchors computation: what a throw or an exchange leg starts from is a
// seat's point, at a fan or through `ownSlotFrom`. A layout whose points no real table has proves it.
describe("throws and exchange legs start from the layout's seat points", () => {
  const real = phoneTable(844, 390);
  const POINTS: Record<FlyDirection, Delta> = {
    top: { dx: 3, dy: -101 },
    bottom: { dx: 5, dy: 107 },
    left: { dx: -211, dy: -13 },
    right: { dx: 223, dy: -17 },
  };
  const odd: TableLayout = { ...real, seatPoint: (dir) => POINTS[dir] };
  const card = (id: string) => ({ id, suit: "clubs", rank: "5", isJoker: false }) as Card;
  const seat = (id: string, n: number) =>
    ({ id, name: id, type: "bot", hand: Array.from({ length: n }, (_, i) => card(`${id}_${i}`)) }) as unknown as Player;
  const players = [seat("me", 5), seat("right", 6), seat("top", 7), seat("left", 8)];
  const seating = { viewerSeat: 0, players, opponents: arrangeOpponents(players, 0) };
  const own = new Map<string, CardFrom>([["x", { x: -40, y: -6, rot: 4, scale: 1.1 }]]);
  const fanFrom = (dir: "top" | "left" | "right", seatIdx: number) => ({
    ...fanPoint(POINTS[dir], dir, odd.scale, players[seatIdx].hand.length),
    scale: FAN_CARD_SCALE,
  });

  test("a throw", () => {
    const pair = { type: "pair", cards: [card("x"), card("y")], strength: 5 } as Combination;
    const mine = readThrownPlay({ combo: pair, playedBy: 0 }, odd, seating, own);
    assert.deepEqual(mine.from, [ownSlotFrom(POINTS.bottom, own.get("x")), ownSlotFrom(POINTS.bottom, undefined)]);
    for (const [seatIdx, dir] of [[1, "right"], [2, "top"], [3, "left"]] as const) {
      assert.deepEqual(readThrownPlay({ combo: pair, playedBy: seatIdx }, odd, seating).from, [fanFrom(dir, seatIdx), fanFrom(dir, seatIdx)], dir);
    }
  });

  test("an exchange", () => {
    const announced = { winnerName: "", loserName: "", winnerIdx: 0, loserIdx: 2, twoJokers: false, oneWay: false, cardReceived: card("t"), cardGiven: card("x") };
    const legs = readExchangeLegs(announced, odd, seating, own);
    assert.deepEqual(legs.receive.from, fanFrom("top", 2));
    assert.deepEqual(legs.receive.to, ownSlotFrom(POINTS.bottom, undefined));
    assert.deepEqual(legs.give.from, ownSlotFrom(POINTS.bottom, own.get("x")));
    assert.deepEqual(legs.give.to, fanFrom("top", 2));
  });

  test("a throw and an exchange leg leave from the same live pose, and a leg lands at rest", () => {
    const pair = { type: "pair", cards: [card("x")], strength: 5 } as Combination;
    const poses = new Map([["top", () => ({ lift: 1, open: 0.8 })]] as const);
    const announced = { winnerName: "", loserName: "", winnerIdx: 0, loserIdx: 2, twoJokers: false, oneWay: false, cardReceived: card("t"), cardGiven: card("x") };
    const legs = readExchangeLegs(announced, odd, seating, own, poses);
    const live = readThrownPlay({ combo: pair, playedBy: 2 }, odd, seating, own, poses).from[0];
    assert.notDeepEqual(live, fanFrom("top", 2));
    assert.deepEqual(legs.receive.from, live);
    assert.deepEqual(legs.give.to, fanFrom("top", 2));
  });

  test("the pile a throw lands on is the layout's", () => {
    const pair = { type: "pair", cards: [card("x")], strength: 5 } as Combination;
    assert.equal(readThrownPlay({ combo: pair, playedBy: 2 }, odd, seating).pile, real.anchors.pile);
  });
});

describe("the middle band, the hand zone and the hand window", () => {
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);
  const tables = PHONES.flatMap((p) => Object.entries(INSETS).map(([inset, insets]) => ({ what: `${p.name} ${inset}`, l: phoneTable(p.width, p.height, insets) })));

  test("the hand window sits between the buttons, a scaled gap from each", () => {
    for (const { what, l } of tables) {
      const { handWindow: w, buttons } = l;
      near(w.x - (buttons.passa.x + buttons.passa.w), HAND_ZONE_GAP * l.furniture, `${what} passa`);
      near(buttons.gioca.x - (w.x + w.w), HAND_ZONE_GAP * l.furniture, `${what} gioca`);
      near(w.y, l.handZone.y, `${what} top`);
      near(w.h, l.handZone.h, `${what} height`);
    }
  });

  test("the keys stand clear of the glass and of the safe area, inside the hand zone", () => {
    for (const { what, l } of tables)
      for (const key of [l.buttons.passa, l.buttons.gioca]) {
        const foot = l.window.height - l.frame.surplus - (key.y + key.h);
        assert.ok(foot >= Math.max(l.frame.bottomPad, 8) - 1e-9, `${what}: a key stands ${foot} over the foot`);
        assert.ok(key.y >= l.handZone.y, `${what}: a key rises out of the hand zone, ${key.y} above ${l.handZone.y}`);
        near(key.w, key.h * KEY_ASPECT, `${what} key's shape`);
      }
  });

  test("play on the left swaps PASSA and GIOCA, and the refused play's float with GIOCA, and nothing else", () => {
    for (const p of PHONES) {
      for (const [inset, insets] of Object.entries(INSETS)) {
        const what = `${p.name} ${inset}`;
        const right = tableLayout({ width: p.width, height: p.height, insets });
        const left = tableLayout({ width: p.width, height: p.height, insets, playOnLeft: true });
        assert.deepEqual(left.buttons, { passa: right.buttons.gioca, gioca: right.buttons.passa }, `${what} buttons`);
        assert.deepEqual([left.placed.passa, left.placed.gioca], [right.placed.gioca, right.placed.passa], `${what} placed`);
        assert.ok(left.buttons.gioca.x < left.handWindow.x && left.buttons.passa.x > left.handWindow.x + left.handWindow.w, `${what}: GIOCA on the left of the row`);
        assert.deepEqual([right.floatBeside.mirrored, left.floatBeside.mirrored], [false, true], `${what} float`);
        const rest = (l: TableLayout) => {
          const { buttons: _b, placed: { passa: _p, gioca: _g, ...placed }, floatBeside: { mirrored: _m, ...beside }, seatPoint: _s, turnPill: _t, ...more } = l;
          return { placed, beside, more };
        };
        assert.deepEqual(rest(left), rest(right), `${what}: the rest of the table stays put`);
      }
    }
  });

  test("the middle band spans the table from the top band down to the hand zone", () => {
    for (const { what, l } of tables) {
      near(l.midBand.y, l.frame.tableTop + topBandHeight(l.scale), `${what} top`);
      near(l.midBand.y + l.midBand.h, l.handZone.y, `${what} foot`);
      assert.deepEqual([l.midBand.x, l.midBand.w], [l.handZone.x, l.handZone.w], what);
    }
  });

  test("the top band runs from the table's top to the middle band, and its seat's ring centres in it", () => {
    for (const { what, l } of tables) {
      near(l.topBand.y, l.frame.tableTop, `${what} top`);
      near(l.topBand.y + l.topBand.h, l.midBand.y, `${what} foot`);
      assert.deepEqual([l.topBand.x, l.topBand.w], [l.midBand.x, l.midBand.w], what);
      near(l.anchors.top.x, l.topBand.x + l.topBand.w / 2, `${what} ring`);
    }
  });

  test("the pile centres between the side hands, in a band that stops at the resting hand", () => {
    for (const { what, l } of tables) {
      near(l.pileBand.x + l.pileBand.w / 2, l.anchors.pile.x, `${what} pile x`);
      near(l.pileBand.y + l.pileBand.h / 2, l.anchors.pile.y, `${what} pile y`);
      near(l.pileBand.y, l.midBand.y, `${what} pile band top`);
      assert.ok(l.pileBand.y + l.pileBand.h <= l.handWindow.y + l.handWindow.h - handVisibleH(l.handCardH) + 1e-9, `${what}: the pile band stops at the resting hand`);
      assert.deepEqual([l.pile.x, l.pile.w, l.pile.h], [l.pileBand.x, l.pileBand.w, PILE_MIN_H], `${what}: the pile is the band's width at its least height`);
      near(l.pile.y + l.pile.h / 2, l.anchors.pile.y, `${what} pile centred`);
      assert.ok(l.pile.y + l.pile.h < l.handZone.y, `${what}: the pile's box stops short of the hand zone`);
    }
  });

  test("each placed box lands on its rect, spanning its parent or at its own size against one edge", () => {
    const sided = PHONES.flatMap((p) => Object.entries(INSETS).flatMap(([inset, insets]) => [false, true].map((playOnLeft) => ({
      what: `${p.name} ${inset}${playOnLeft ? " play on the left" : ""}`,
      l: tableLayout({ width: p.width, height: p.height, insets, playOnLeft }),
    }))));
    for (const { what, l } of sided) {
      const table = { x: l.tableBox.left, y: l.tableBox.top, w: l.window.width - l.tableBox.left - l.tableBox.right, h: l.window.height - l.tableBox.top - l.tableBox.bottom };
      const cases = [
        ["topBand", table, l.topBand],
        ["midBand", table, l.midBand],
        ["seatTop", l.topBand, l.seats.top],
        ["seatLeft", l.midBand, l.seats.left],
        ["seatRight", l.midBand, l.seats.right],
        ["pile", l.midBand, l.pile],
        ["handZone", table, l.handZone],
        ["handWindow", l.handZone, l.handWindow],
        ["passa", l.handZone, l.buttons.passa],
        ["gioca", l.handZone, l.buttons.gioca],
      ] as const;
      assert.deepEqual(cases.map(([key]) => key).sort(), Object.keys(l.placed).sort(), `${what}: every placed box is checked`);
      for (const [key, outer, inner] of cases) {
        const p: Partial<Record<"left" | "right" | "width" | "top" | "bottom" | "height", number>> = l.placed[key];
        assert.equal(Object.keys(p).length, 4, `${what} ${key}: two lengths per axis`);
        const x = p.left ?? outer.w - p.right! - p.width!;
        const y = p.top ?? outer.h - p.bottom! - p.height!;
        near(outer.x + x, inner.x, `${what} ${key} left`);
        near(outer.y + y, inner.y, `${what} ${key} top`);
        near(p.width ?? outer.w - x - p.right!, inner.w, `${what} ${key} width`);
        near(p.height ?? outer.h - y - p.bottom!, inner.h, `${what} ${key} height`);
      }
      const pins = Object.fromEntries(Object.entries(l.placed).map(([key, p]) => [key, Object.keys(p).sort().join(" ")]));
      const [passaSide, giocaSide] = l.floatBeside.mirrored ? ["right", "left"] : ["left", "right"];
      assert.ok(l.floatBeside.mirrored === l.buttons.gioca.x < l.buttons.passa.x, `${what}: GIOCA on the side it is placed against`);
      const pile: Partial<Record<"top" | "height", number>> = l.placed.pile;
      near(pile.top!, l.anchors.pile.y - PILE_MIN_H / 2 - l.midBand.y, `${what}: the pile's top, from the middle band's, centres it on the anchor`);
      near(pile.height!, PILE_MIN_H, `${what}: the pile's height`);
      assert.deepEqual(pins, {
        topBand: "height left right top",
        midBand: "bottom left right top",
        seatTop: "height left top width",
        seatLeft: "height left top width",
        seatRight: "height right top width",
        pile: "height left right top",
        handZone: "bottom left right top",
        handWindow: "bottom left right top",
        passa: `bottom height ${passaSide} width`,
        gioca: `bottom height ${giocaSide} width`,
      }, `${what}: a box of its own size stands against the edge it is drawn at`);
    }
  });

  test("the hand row rests centred in the window, or at one end of its pan when it scrolls", () => {
    let scrolled = 0;
    for (const { what, l } of tables) {
      for (const n of [5, 27]) {
        const row = layoutHandRow({ ids: Array.from({ length: n }, (_, i) => `c${i}`), size: handCardSize(l.scale, false, false), roomW: l.frame.handRoomW, availW: l.handWindow.w, ceiling: l.handCeiling });
        const rest = l.handWindow.w / 2 + row.left;
        if (row.scrollable) {
          scrolled++;
          near(rest, -row.panLimit, `${what} ${n} scrolled`);
        } else near(rest + row.width / 2, l.handWindow.w / 2, `${what} ${n} centred`);
      }
    }
    assert.ok(scrolled > 0, "some table scrolls its widest hand");
  });
});

test("at every table, a note at the round's result has room for its own height between the side fans and the result", () => {
  let tables = 0;
  for (const { width, height } of WINDOWS)
    for (const [name, insets] of Object.entries(INSETS)) {
      const l = tableLayout({ width, height, insets });
      const { y, h } = l.noteRoom.result;
      const at = `${width}x${height} ${name}`;
      const kind = tableNoteKind(h, l.scale);
      const box = noticeBox(kind, l.scale);
      const lines = kind === "tableNote" ? 1 + box.lines : 1;
      const drawn = 2 * box.padY + lines * (box.lineHeight ?? box.fontSize);
      assert.ok(drawn <= h, `${at}: a ${kind} ${drawn} high in ${h}`);
      assert.ok(y >= l.anchors.left.y + drawnFanBounds(l.scale).sideH / 2 - 0.01, `${at}: the note's room starts over a side fan`);
      assert.ok(y + h <= l.result.y + 0.01, `${at}: the note's room runs into the result`);
      tables++;
    }
  assert.ok(tables > 20);
});

describe("the turn pill's box holds every state it can carry", () => {
  const SIZES = [[568, 320], [667, 375], [844, 390], [932, 430], [1024, 768], [1440, 900]] as const;
  const said = (run: string) => ({ runs: [{ run }] }) as NoticeContent[number];
  for (const locale of SUPPORTED_LOCALES)
    test(`the viewer's own link, on one line, Retry on its own under it: ${locale}`, () => {
      for (const [width, height] of SIZES)
        // No phone under 812 points long has a notch.
        for (const insets of width < 812 ? [INSETS["0/0"]] : [INSETS["0/0"], INSETS["62/21/62"]]) {
          const layout = tableLayout({ width, height, insets });
          const s = layout.furniture;
          const room = (says: TurnPillSays) => layout.turnPill(says).w - noticeWidth("turn", locale, s, [{ dot: true }]) - noticeBox("turn", s).gap;
          const words = (run: string) => noticeWidth("turn", locale, s, [said(run)]) - noticeWidth("turn", locale, s, []);
          const where = `${width}x${height} ${insets.left}`;
          for (const run of ["text:offlineBanner.text", "text:onlineGame.reconnecting", "text:onlineGame.backOnline", "text:onlineGame.connectionLost", "key:common.retry"])
            assert.ok(words(run) <= room("sentence"), `${where}: ${run} is ${words(run)} in ${room("sentence")}`);
        }
    });
});
