import { test } from "node:test";
import assert from "node:assert/strict";
import { createParticles, spawn, step } from "../../components/table/particles.ts";
import { CELLS, D, DRAW_STRIDE, FACES, SHEET, layout } from "../../components/table/particleSprites.ts";

function drawOf(p: Parameters<typeof spawn>[1]) {
  const s = createParticles(1);
  spawn(s, p);
  const out = new Float32Array(DRAW_STRIDE);
  layout(s, out);
  const at = (u: number, v: number) => ({
    x: out[D.scos] * u - out[D.ssin] * v + out[D.tx],
    y: out[D.ssin] * u + out[D.scos] * v + out[D.ty],
  });
  const cell = CELLS.find((c) => c.y === out[D.y] && out[D.x] >= c.x && out[D.x] < c.x + c.w * c.across)!;
  return { out, at, cell };
}

const close = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-3, `${msg}: ${a} against ${b}`);

test("the cells tile the sheet without overlapping", () => {
  const wide = (c: (typeof CELLS)[number]) => c.w * c.across;
  for (const [i, a] of CELLS.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + wide(a) <= SHEET.width && a.y + a.h <= SHEET.height, `cell ${i} off the sheet`);
    for (const b of CELLS.slice(i + 1)) {
      const apart = a.x + wide(a) <= b.x || b.x + wide(b) <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      assert.ok(apart, `${a.shape} overlaps ${b.shape}`);
    }
  }
});

test("a puff's sprite centre lands on the particle, scaled to its radius", () => {
  const { out, at, cell } = drawOf({ x: 300, y: 120, size: 1.5, col: "#ffe2a8" });
  assert.equal(cell.shape, "soft");
  const c = at(cell.cx, cell.cy);
  close(c.x, 300, "x");
  close(c.y, 120, "y");
  const edge = at(cell.cx + cell.r, cell.cy);
  close(edge.x - c.x, 1.5, "radius");
  close(out[D.r], 1, "red");
  close(out[D.a], 1, "alpha at birth");
});

test("a suit piece turns about its middle, and shrinks away at the end of its life", () => {
  const { at, cell } = drawOf({ x: 50, y: 60, size: 10, turn: Math.PI / 2, shape: "hearts" });
  const mid = at(cell.cx, cell.cy);
  close(mid.x, 50, "x");
  close(mid.y, 60, "y");
  const right = at(cell.cx + cell.r, cell.cy);
  close(right.x, 50, "a quarter turn carries its side");
  close(right.y, 70, "down");

  const s = createParticles(1);
  spawn(s, { x: 50, y: 60, size: 10, life: 1, shape: "hearts" });
  step(s, 0.9);
  const out = new Float32Array(DRAW_STRIDE);
  layout(s, out);
  assert.ok(out[D.scos] < (10 / cell.r) * 0.4);
  assert.equal(out[D.a], 1, "it is solid to the last");
});

test("a suit piece tumbles through all its faces in half a turn", () => {
  const s = createParticles(1);
  spawn(s, { x: 0, y: 0, size: 10, life: 10, tumble: Math.PI, shape: "clubs" });
  const out = new Float32Array(DRAW_STRIDE);
  const seen = new Set<number>();
  for (let i = 0; i < 4 * FACES; i++) {
    layout(s, out);
    seen.add(out[D.x]);
    step(s, 1 / (4 * FACES));
  }
  assert.equal(seen.size, FACES);
});

test("a gold piece turns through its own faces", () => {
  const facesOf = (gold: boolean) => new Set(Array.from({ length: FACES }, (_, f) => drawOf({ x: 0, y: 0, size: 10, turn: ((f + 0.5) * Math.PI) / FACES, shape: "spades", gold }).out[D.x]));
  const [enamel, gold] = [facesOf(false), facesOf(true)];
  assert.equal(gold.size, FACES);
  assert.ok([...gold].every((x) => !enamel.has(x) && x < SHEET.width));
});
