// How a dealt card and the pack it leaves are posed.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Motion } from "../../lib/tokens.ts";
import { backDealArc, dealEase, dealFlight, dealGlide, handDealArc, handGathered, handTurn, handTurnMs, packPose } from "../../components/table/dealPose.ts";

const near = (actual: number, expected: number, what: string) => assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual}, expected ${expected}`);

describe("the deal's arc", () => {
  test("eases out cubically", () => {
    for (const [k, e] of [[0, 0], [0.5, 0.875], [1, 1]]) near(dealEase(k), e, `k ${k}`);
  });

  test("the viewer's card lifts 18·sin(πe), turns from −20° to its rest, and grows from 0.8", () => {
    const rest = 7;
    const cases = [
      { e: 0, lift: 0, rot: -20, scale: 0.8 },
      { e: 0.5, lift: 18, rot: -6.5, scale: 0.9 },
      { e: 1, lift: 0, rot: 7, scale: 1 },
    ];
    for (const c of cases) {
      const p = handDealArc(c.e, rest);
      near(p.lift, c.lift, `lift at ${c.e}`);
      near(p.rot, c.rot, `rot at ${c.e}`);
      near(p.scale, c.scale, `scale at ${c.e}`);
    }
  });

  test("an opponent's back turns from 0 to its fan's angle and grows to the size it is held at, without lift", () => {
    const cases = [
      { e: 0, rot: 0, scale: 1 },
      { e: 0.5, rot: -45, scale: 1.05 },
      { e: 1, rot: -90, scale: 1.1 },
    ];
    for (const c of cases) {
      const p = backDealArc(c.e, -90, 1.1);
      near(p.rot, c.rot, `rot at ${c.e}`);
      near(p.scale, c.scale, `scale at ${c.e}`);
    }
  });

  test("a back flies straight from the pile, drawn only between leaving and landing", () => {
    const leg = { key: "a", leaveMs: 100, flightMs: 260, to: { dx: 200, dy: -80, rot: 90, scale: 0.9 } };
    assert.equal(dealFlight(leg, 100).inAir, false);
    const mid = dealFlight(leg, 230);
    assert.equal(mid.inAir, true);
    near(mid.dx, 200 * dealGlide(0.5), "dx halfway");
    near(mid.dy, -80 * dealGlide(0.5), "dy halfway");
    near(mid.rot, 90 * dealGlide(0.5), "rot halfway");
    near(mid.scale, 1 - 0.1 * dealGlide(0.5), "scale halfway");
    assert.equal(dealFlight(leg, 360).inAir, false);
  });

  test("a dealt card leaves softly and stops softly", () => {
    const speed = (k: number) => (dealGlide(k + 0.005) - dealGlide(k - 0.005)) / 0.01;
    assert.ok(speed(0.01) < speed(0.15) && speed(0.99) < speed(0.5) / 20);
    assert.deepEqual([dealGlide(0), dealGlide(1)], [0, 1]);
  });

  test("the dealt hand lies gathered until it opens, and opens without a step", () => {
    const { open } = Motion.deal;
    assert.equal(handGathered(-500), handGathered(0));
    assert.ok(handGathered(0) > 0.2 && handGathered(0) < 0.5);
    assert.equal(handGathered(open), 0);
    for (let ms = 16; ms <= open; ms += 16) assert.ok(handGathered(ms - 16) - handGathered(ms) < 0.03 && handGathered(ms) <= handGathered(ms - 16));
  });

  test("the pack is shuffled and whole again before its first card leaves, and goes with the last", () => {
    const [starts, last] = [600, 2600];
    const pose = (ms: number) => packPose(starts + ms, starts, last);
    assert.equal(pose(0).half, 0);
    assert.ok(Math.max(...Array.from({ length: 30 }, (_, i) => pose(i * 16).half)) > 0.2);
    for (let ms = Motion.deal.shuffle; ms < last - starts; ms += 50) assert.deepEqual([pose(ms).half, pose(ms).turn, pose(ms).opacity], [0, 0, 1]);
    assert.equal(packPose(last, starts, last).opacity, 0);
  });

  test("an own hand turns over from its backs card by card, left to right, and lies whole by the end", () => {
    const cards = 18;
    assert.deepEqual(handTurn(0, 0), { width: 1, back: true });
    for (let ms = 0; ms <= handTurnMs(cards); ms += 10)
      for (let i = 1; i < cards; i++) assert.ok(handTurn(ms, i).back || !handTurn(ms, i - 1).back, `card ${i} is open before the one at its left, at ${ms}`);
    for (let i = 0; i < cards; i++) assert.deepEqual(handTurn(handTurnMs(cards), i), { width: 1, back: false });
    assert.ok(handTurnMs(cards) < 700, `the whole hand takes ${handTurnMs(cards)} ms`);
  });
});
