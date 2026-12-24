// tests/ui-rules/burstScene.test.ts — the effects scene: idle until something is thrown, awake while anything flies or rings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { burstIdle, createBurstScene, landInto, stepBurst, throwInto } from "../../components/table/burstScene.ts";
import { WAVES_MS } from "../../components/impact.ts";
import type { Landed } from "../../components/table/particles.ts";
import { mulberry32 } from "../support/game.ts";

const REACH = 500;
const land = (tier: Landed["tier"]): Landed => ({ tier, cards: 4, x: 422, y: 175, w: 150, h: 88 });

test("a scene with nothing flying is idle, a spawn wakes it, and a spent one leaves it idle", () => {
  const scene = createBurstScene();
  assert.equal(burstIdle(scene), true);
  throwInto(scene, [{ x: 100, y: 100, life: 0.04, size: 4 }]);
  assert.equal(burstIdle(scene), false);
  stepBurst(scene, 50, REACH);
  assert.equal(burstIdle(scene), true);
});

test("only a bomb rings, from where it struck, out to the reach and then not at all", () => {
  const scene = createBurstScene();
  landInto(scene, land("pair"), "#C4E8CE", 1, mulberry32(1));
  assert.equal(scene.ringing, -1);
  landInto(scene, land("bomb"), "#C4E8CE", 1, mulberry32(1));
  assert.deepEqual([scene.x, scene.y], [422, 175]);
  let farthest = 0;
  for (let ms = 0; ms < WAVES_MS + 20; ms += 10) {
    stepBurst(scene, 10, REACH);
    farthest = Math.max(farthest, ...scene.rings.map((r) => r.r));
  }
  assert.ok(farthest > REACH * 0.95 && farthest <= REACH);
  assert.equal(scene.ringing, -1);
  assert.ok(scene.rings.every((r) => r.opacity === 0));
});

test("a page that stalls picks its burst up where it was", () => {
  const scene = createBurstScene();
  landInto(scene, land("bomb"), "#C4E8CE", 1, mulberry32(1));
  stepBurst(scene, 4000, REACH);
  assert.equal(scene.ringing, 50);
});
