import test from "node:test";
import assert from "node:assert/strict";
import { flatMatrix, type Op } from "../../lib/flatMatrix.ts";

/** Where `ops` puts a point of a flat view, each op carried out on the point itself, last one first, as CSS defines them. */
function byHand(ops: readonly Op[], x: number, y: number): [number, number] {
  let p = [x, y, 0, 1];
  for (const op of [...ops].reverse()) {
    const [a, b, c, w] = p;
    if ("translateX" in op) p = [a + op.translateX * w, b, c, w];
    else if ("translateY" in op) p = [a, b + op.translateY * w, c, w];
    else if ("scale" in op) p = [a * op.scale, b * op.scale, c, w];
    else if ("perspective" in op) p = [a, b, c, w - c / op.perspective];
    else {
      const r = (parseFloat(Object.values(op)[0] as string) * Math.PI) / 180;
      const [cos, sin] = [Math.cos(r), Math.sin(r)];
      if ("rotateX" in op) p = [a, b * cos - c * sin, b * sin + c * cos, w];
      else if ("rotateY" in op) p = [a * cos + c * sin, b, c * cos - a * sin, w];
      else p = [a * cos - b * sin, a * sin + b * cos, c, w];
    }
  }
  return [p[0] / p[3], p[1] / p[3]];
}

const TILT: Op[] = [{ translateX: 40 }, { translateY: -12 }, { perspective: 700 }, { rotateZ: "9deg" }, { rotateY: "-52deg" }, { rotateX: "14deg" }, { scale: 1.7 }];

test("a tilted view is drawn where its own transforms put it, and all of it at one depth", () => {
  const m = flatMatrix(TILT);
  for (const [x, y] of [[-50, -70], [50, -70], [50, 70], [-50, 70]]) {
    const w = m[3] * x + m[7] * y + m[15];
    const at = [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w];
    byHand(TILT, x, y).forEach((v, i) => assert.ok(Math.abs(v - at[i]) < 1e-9, `${at} for ${byHand(TILT, x, y)}`));
    assert.equal(m[2] * x + m[6] * y + m[14], 0);
  }
});

test("a view that has come to rest square is a plain 2D transform", () => {
  const m = flatMatrix([{ translateX: 3 }, { perspective: 700 }, { rotateY: "0deg" }, { scale: 2 }]);
  assert.deepEqual([m[2], m[3], m[6], m[7], m[8], m[9], m[10], m[11], m[14], m[15]].map((v) => v + 0), [0, 0, 0, 0, 0, 0, 1, 0, 0, 1]);
});
