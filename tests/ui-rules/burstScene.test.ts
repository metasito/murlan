// tests/ui-rules/burstScene.test.ts — the effects scene: idle until something is thrown, awake while anything flies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { burstIdle, createBurstScene, landInto, stepBurst, throwInto } from "../../components/table/burstScene.ts";
import type { Landed } from "../../components/table/particles.ts";
import { mulberry32 } from "../support/game.ts";

const land = (tier: Landed["tier"]): Landed => ({ tier, grade: { height: 0, run: 0, cards: 4, suit: null }, cards: 4, x: 422, y: 175, w: 150, h: 88, from: "left", crowned: null, rim: { x: 138, y: 60, w: 576 } });

test("a scene with nothing flying is idle, a spawn wakes it, and a spent one leaves it idle", () => {
  const scene = createBurstScene();
  assert.equal(burstIdle(scene), true);
  throwInto(scene, [{ x: 100, y: 100, life: 0.04, size: 4 }]);
  assert.equal(burstIdle(scene), false);
  stepBurst(scene, 50);
  assert.equal(burstIdle(scene), true);
});

test("a page that stalls picks its burst up where it was", () => {
  const scene = createBurstScene();
  landInto(scene, land("bomb"), "#C4E8CE", 1, mulberry32(1));
  const { live } = scene.s;
  stepBurst(scene, 4000);
  assert.equal(scene.s.live, live);
  assert.ok(scene.bands.length > 0 && scene.rim.some((v, i) => i % 4 === 3 && v > 0));
  for (let ms = 0; ms < 3000; ms += 16) stepBurst(scene, 16);
  assert.equal(burstIdle(scene), true);
});
