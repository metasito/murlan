// Where a thrown card starts, from the seat that threw it.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fanPoint } from "../../components/fanGeometry.ts";
import { arrangeOpponents, seatDisc } from "../../components/seatLayout.ts";
import { dealLegs } from "../../components/table/dealSlots.ts";
import { fanCard, readThrownPlay } from "../../components/table/throws.ts";
import { tableLayout, type Seating } from "../../components/tableLayout.ts";
import { handCountOf } from "../../shared/protocol.ts";
import type { Card, Combination, Player } from "../../lib/game/gameEngine.ts";

describe("readThrownPlay", () => {
  const card = (id: string) =>
    ({ id, suit: "clubs", rank: "5", isJoker: false }) as Card;
  const seat = (id: string, cards: number) =>
    ({
      id,
      name: id,
      type: "bot",
      hand: Array.from({ length: cards }, (_, i) => card(`${id}_${i}`)),
    }) as unknown as Player;

  const PAIR = { type: "pair", cards: [card("x"), card("y")], strength: 5 } as Combination;
  const BOMB = { type: "bomb", cards: [card("b")], strength: 9 } as Combination;

  /** Four seats, the viewer at 0, everyone still holding cards. */
  const table = (thrower: number, throwerCards = 6) => {
    const players = [seat("me", 5), seat("right", 6), seat("top", 7), seat("left", 8)];
    players[thrower] = seat(["me", "right", "top", "left"][thrower]!, throwerCards);
    return players;
  };

  const layout = tableLayout({ width: 844, height: 390, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
  const { frame } = layout;
  const read = (players: Player[], playedBy: number, combo = PAIR) =>
    readThrownPlay({ combo, playedBy }, layout, { viewerSeat: 0, players, opponents: arrangeOpponents(players, 0) });

  test("the cards are the combination's own, thrown from the seat that played it", () => {
    const thrown = read(table(2), 2);
    assert.deepEqual(thrown.cards, PAIR.cards);
    assert.equal(thrown.dir, "top");
  });

  test("every throw lands on the pile's one centre, midway between the table's edges", () => {
    const [right, left] = [read(table(1), 1).pile, read(table(3), 3).pile];
    assert.deepEqual(right, left);
    assert.equal(right.x, frame.tableLeft + (844 - frame.tableLeft - frame.tableRight) / 2);
    assert.ok(
      right.y > frame.tableTop && right.y < 390 - layout.handCardH,
      `pile centre ${right.y} outside the band between the top seat and the hand`
    );
  });

  test("a bomb and a royal straight land heavier than anything else", () => {
    assert.equal(read(table(2), 2, BOMB).heavy, true);
    assert.equal(
      read(table(2), 2, { type: "royal_straight", cards: [card("r")], strength: 9 } as Combination)
        .heavy,
      true
    );
    assert.equal(read(table(2), 2).heavy, false);
  });

  test("the going-out catch is owed only when the throw left the hand empty", () => {
    assert.equal(read(table(2, 0), 2).emptiedHand, true, "the thrower has nothing left");
    assert.equal(read(table(2, 1), 2).emptiedHand, false, "one card is not none");
  });

  test("an opponent's throw leaves its hand where the hand stands, mid-lift too", () => {
    const players = table(1);
    const from = (lift: number) =>
      readThrownPlay({ combo: PAIR, playedBy: 1 }, layout, { viewerSeat: 0, players, opponents: arrangeOpponents(players, 0) }, undefined, new Map([["right", () => ({ lift, low: 0 })]])).from[0]!;
    assert.deepEqual(from(0), read(players, 1).from[0]);
    const held = handCountOf(players[1]!);
    const middle = (lift: number) => fanPoint({ dx: 0, dy: 0 }, "right", layout.scale, held, { lift, low: 0 }, PAIR.cards.length).y;
    assert.ok(Math.abs(from(1).y - from(0).y) > 0.05, "a hand held up throws from where it is drawn at rest");
    assert.ok(Math.abs(from(1).y - from(0).y - (middle(1) - middle(0))) < 1e-9, "a throw leaves from beside the hand held up");
    assert.ok(Math.abs(from(1).x - from(0).x) < 1);
  });

  const ringFromPile = (thrown: ReturnType<typeof read>, count: number) => {
    const fan = fanPoint({ dx: 0, dy: 0 }, thrown.dir as "top" | "left" | "right", layout.stands[thrown.dir as "top" | "left" | "right"], count, undefined, thrown.cards.length);
    return { x: thrown.from[0]!.x - fan.x, y: thrown.from[0]!.y - fan.y };
  };
  const samePlace = (a: { x: number; y: number }, b: { x: number; y: number }, what: string) =>
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-9, `${what}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);

  test("the top seat's ring does not move with that seat's own count", () => {
    const at = (count: number) => ringFromPile(read(table(2, count), 2), count);
    for (const count of [1, 2, 5, 13]) samePlace(at(count), at(0), `${count} cards`);
  });

  test("a side seat's ring does not move with that seat's own count", () => {
    for (const seat of [1, 3]) {
      const at = (count: number) => ringFromPile(read(table(seat, count), seat), count);
      for (const count of [1, 2, 4, 13]) samePlace(at(count), at(0), `seat ${seat}, ${count} cards`);
    }
  });

  test("the pile does not move with the top seat's count", () => {
    const pile = (topCards: number) => {
      const players = table(1);
      players[2] = seat("top", topCards);
      return read(players, 1).pile;
    };
    for (const count of [0, 1, 3, 13]) assert.deepEqual(pile(count), pile(7), `the top seat holding ${count}`);
  });

  test("each seat throws from its own side", () => {
    const players = table(1);
    const origins = [1, 2, 3].map((s) => ({
      dir: read(players, s).dir,
      dx: read(players, s).from[0]!.x,
    }));
    assert.deepEqual(
      origins.map((o) => o.dir),
      ["right", "top", "left"]
    );
    assert.ok(origins[0]!.dx > 0, "the right seat throws from the right");
    assert.ok(origins[2]!.dx < 0, "the left seat throws from the left");
    assert.ok(Math.abs(origins[1]!.dx) < 1, "the top seat throws straight down the middle");
  });
});

test("at a table only watched, cards leave and reach every seat clear of its medal, the one at the foot too", () => {
  const layout = tableLayout({ width: 844, height: 390, insets: { top: 0, bottom: 0, left: 0, right: 0 }, watching: true });
  const players = Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `p${i}`, hand: [] }) as unknown as Player);
  const seating: Seating = { viewerSeat: 0, players, opponents: arrangeOpponents(players, 0) };
  const legs = dealLegs(layout, seating, { key: 1, offsetMs: 0, counts: [13, 13, 14, 14] });
  assert.equal(legs.length, 54, "every seat is dealt to, the watched one too");
  for (const [seat, dir] of (["bottom", "right", "top", "left"] as const).entries()) {
    const at = layout.seatPoint(dir);
    const { x, y } = fanCard(dir, seat, layout, seating);
    assert.ok(Math.hypot(at.dx - x, at.dy - y) > seatDisc(layout.stands.top) / 2, `${dir}: over its face`);
    const dealt = legs.find((leg) => leg.key.startsWith(`1-${seat}-`))!.to;
    assert.deepEqual([dealt.dx, dealt.dy], [x, y], `${dir}: dealt elsewhere than it throws from`);
  }
});
