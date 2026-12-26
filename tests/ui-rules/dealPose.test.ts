// The dealt card's arc, against the lantern mockup's `dealRun` and `flyBack` (#1262).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { backDealArc, dealEase, dealFlight, handDealArc, handTurn, handTurnMs } from "../../components/table/dealPose.ts";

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
    near(mid.dx, 200 * 0.875, "dx halfway");
    near(mid.dy, -80 * 0.875, "dy halfway");
    near(mid.rot, 90 * 0.875, "rot halfway");
    near(mid.scale, 1 - 0.1 * 0.875, "scale halfway");
    assert.equal(dealFlight(leg, 360).inAir, false);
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
