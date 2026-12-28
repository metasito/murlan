import { test } from "node:test";
import assert from "node:assert/strict";
import { RIM_ART } from "../../components/table/clothRect.ts";
import { glintRun, LAMP_SIDES, rimAt, RIM_RUN } from "../../components/table/lampLight.ts";
import { KNOTS } from "../../components/table/rimBand.ts";
import { DARK, litAt, RIM_BOXES, RIM_LIGHTS, rimLightsIn } from "../../components/table/rimLights.ts";

const { rimW, corner, rim } = RIM_ART;

test("the light runs on the rim's own line, without a jump, from one seat's side of the table to the next one's", () => {
  const side = (s: number) => {
    const { x, y } = rimAt(s);
    return y > 60 && Math.abs(x - rimW / 2) > rimW / 2 - rim ? (y > 300 ? "bottom" : x < rimW / 2 ? "left" : "right") : Math.abs(x - rimW / 2) < 1 ? "top" : null;
  };
  for (const from of LAMP_SIDES)
    for (const to of LAMP_SIDES) {
      if (from === to) continue;
      const run = glintRun(from, to);
      assert.equal(side(run.from), from, `${from} to ${to} begins`);
      assert.equal(side(run.to), to, `${from} to ${to} ends`);
      let last = rimAt(run.from);
      for (let i = 1; i <= 200; i++) {
        const at = rimAt(run.from + ((run.to - run.from) * i) / 200);
        assert.ok(Math.hypot(at.x - last.x, at.y - last.y) < 8, `${from} to ${to} jumps at ${i}`);
        const inset = Math.min(at.x, rimW - at.x) < corner && at.y < corner ? corner - Math.hypot(corner - Math.min(at.x, rimW - at.x), corner - at.y) : Math.min(at.x, rimW - at.x, at.y);
        assert.ok(Math.abs(inset - rim / 2) < 0.01, `${from} to ${to} leaves the rim at ${i}`);
        last = at;
      }
    }
});

test("the app's lights lie along the whole rim, evenly, each on the rim's own line and ending where the next has its middle", () => {
  const rimAtHand = { x: 0, y: 0, w: rimW };
  const lies = rimLightsIn(rimAtHand);
  RIM_LIGHTS.forEach(({ s, art }, i) => {
    const next = RIM_LIGHTS[i + 1]?.s ?? RIM_RUN;
    assert.ok(next - s > 70 && next - s < 80, `light ${i} stands ${next - s} from the next`);
    const { x, y, w, h, turn, over } = lies[i];
    const { sin, cos, PI } = Math;
    // Where on its picture the light's own middle and both its ends are, taken where the view puts them.
    const box = RIM_BOXES[art];
    const [half, m] = [Math.SQRT1_2 * (corner - rim / 2), corner];
    const on = art === "along" ? [[-w / 2, 0], [0, 0], [w / 2, 0]] : art === "into" ? [[rim / 2, box.y + box.h], [rim / 2, m], [m - half, m - half]] : [[rim / 2, m], [m - half, m - half], [m, rim / 2]];
    const placed = on.map(([u, v]) => {
      const [dx, dy] = art === "along" ? [u, v] : [(u - box.x - w / 2) * (over ? -1 : 1), v - box.y - h / 2];
      const a = (turn * PI) / 180;
      return [x + dx * cos(a) - dy * sin(a), y + dx * sin(a) + dy * cos(a)];
    });
    const before = RIM_LIGHTS[i - 1]?.s ?? 0;
    const ends = [before, next].map(rimAt);
    const middle = rimAt(s);
    assert.ok(Math.hypot(placed[1][0] - middle.x, placed[1][1] - middle.y) < 0.6, `light ${i} is off its place`);
    for (const end of ends) assert.ok(Math.min(...[placed[0], placed[2]].map(([px, py]) => Math.hypot(px - end.x, py - end.y))) < 1.5, `light ${i} does not reach its neighbour`);
  });
});

test("a rim lit all along is lit so in each of its lights, in its own colour, and a dark one in none", () => {
  const knots = new Float32Array(4 * KNOTS).map((_, i) => [1, 0.5, 0, 0.8][i % 4]);
  for (const { s } of RIM_LIGHTS) {
    const { light, colour } = litAt(knots, s);
    assert.ok(Math.abs(light - 0.8) < 1e-6);
    assert.equal(colour, "rgb(255,128,0)");
  }
  assert.equal(litAt(new Float32Array(4 * KNOTS), 300), DARK);
});
