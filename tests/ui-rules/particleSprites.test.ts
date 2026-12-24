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
  const cell = CELLS.find((c) => c.x === out[D.x] && (out[D.y] - c.y) % c.h === 0)!;
  return { out, at, cell };
}

const close = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-3, `${msg}: ${a} against ${b}`);

test("the cells tile the sheet without overlapping", () => {
  const tall = (c: (typeof CELLS)[number]) => c.h * (c.path ? FACES : 1);
  for (const [i, a] of CELLS.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= SHEET.width && a.y + tall(a) <= SHEET.height, `cell ${i} off the sheet`);
    for (const b of CELLS.slice(i + 1)) {
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + tall(a) <= b.y || b.y + tall(b) <= a.y;
      assert.ok(apart, `${a.shape} overlaps ${b.shape}`);
    }
  }
});

test("a dot's sprite centre lands on the particle, scaled to its radius", () => {
  const { out, at, cell } = drawOf({ x: 300, y: 120, size: 1.5, col: "#ffe2a8" });
  assert.equal(cell.shape, "dot");
  const c = at(cell.cx, cell.cy);
  close(c.x, 300, "x");
  close(c.y, 120, "y");
  const edge = at(cell.cx + cell.r, cell.cy);
  close(edge.x - c.x, 1.5, "radius");
  close(out[D.r], 1, "red");
  close(out[D.a], 1, "alpha at birth");
});

test("a spark runs from its head back along −v·0.035, as wide as its size", () => {
  const { out, at, cell } = drawOf({ x: 200, y: 100, vx: 120, vy: -50, size: 2, shape: "spark" });
  assert.equal(cell.shape, "spark");
  const head = at(cell.cx, cell.cy);
  close(head.x, 200, "head x");
  close(head.y, 100, "head y");
  const len = Math.hypot(120, -50) * 0.035;
  const scale = Math.hypot(out[D.scos], out[D.ssin]);
  const tail = at(cell.cx + len / scale, cell.cy);
  close(tail.x, 200 - 120 * 0.035, "tail x");
  close(tail.y, 100 + 50 * 0.035, "tail y");
  close(scale * 2 * cell.r, 2, "width");
  close(out[D.w], cell.cx + len / scale + cell.r, "sprite cut past the tail's cap");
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
});

test("a suit piece tumbles through all its faces in half a turn", () => {
  const s = createParticles(1);
  spawn(s, { x: 0, y: 0, size: 10, life: 10, tumble: Math.PI, shape: "clubs" });
  const out = new Float32Array(DRAW_STRIDE);
  const seen = new Set<number>();
  for (let i = 0; i < 4 * FACES; i++) {
    layout(s, out);
    seen.add(out[D.y]);
    assert.ok(out[D.y] + out[D.h] <= SHEET.height);
    step(s, 1 / (4 * FACES));
  }
  assert.equal(seen.size, FACES);
});
