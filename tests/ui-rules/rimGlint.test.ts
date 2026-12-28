import { test } from "node:test";
import assert from "node:assert/strict";
import { RIM_ART } from "../../components/table/clothRect.ts";
import { glintRun, LAMP_SIDES, rimAt } from "../../components/table/lampLight.ts";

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
