// tests/e2e/fanGeometry.spec.ts — the design draws a seat's hand as cards turned about their own middles on a circle;
// `heldFan` turns each back about the hand's grip. The browser lays out the design's own cards here, and every back's box
// must stand where `heldFan`'s corners put it.
import { test, expect } from "./fixtures";
import { heldFan } from "../../components/fanGeometry";

/** The seat's middle and the hand's, and the way its heads point, on the design's 844x390 table. */
const SEATS = {
  top: { at: { x: 422, y: 38 }, fan: { x: 422, y: 114 }, heads: 180 },
  left: { at: { x: 90, y: 178 }, fan: { x: 184, y: 178 }, heads: 90 },
  right: { at: { x: 754, y: 178 }, fan: { x: 660, y: 178 }, heads: -90 },
} as const;

test("each back of every seat's hand stands where the design's own CSS puts it", async ({ page }) => {
  await page.setContent(`<div id=t style="position:absolute;left:0;top:0;width:844px;height:390px"></div>`);
  for (const side of ["top", "left", "right"] as const) {
    for (const n of [1, 4, 13, 18]) {
      const { at, fan: middle, heads } = SEATS[side];
      const boxes = await page.evaluate(
        ({ middle, heads, n }) => {
          const [w, h, radius] = [28, 39, 54.5];
          const rad = (d: number) => (d * Math.PI) / 180;
          const pinch = { x: middle.x - Math.sin(rad(heads)) * radius, y: middle.y + Math.cos(rad(heads)) * radius };
          const step = Math.min(9, 66 / Math.max(1, n - 1));
          const table = document.getElementById("t")!;
          table.innerHTML = "";
          return Array.from({ length: n }, (_, i) => {
            const turn = heads + (i - (n - 1) / 2) * step;
            const x = pinch.x + Math.sin(rad(turn)) * radius;
            const y = pinch.y - Math.cos(rad(turn)) * radius;
            const card = document.createElement("div");
            card.style.cssText = `position:absolute;width:${w}px;height:${h}px;left:${-w / 2}px;top:${-h / 2}px;transform:translate(${x}px, ${y}px) rotate(${turn}deg)`;
            table.appendChild(card);
            const r = card.getBoundingClientRect();
            return [r.left, r.top, r.right, r.bottom];
          });
        },
        { middle, heads, n }
      );
      const fan = heldFan(side, n, 1);
      fan.backs.forEach((back, i) => {
        const xs = back.corners.map(([x]) => at.x + fan.grip.x + x);
        const ys = back.corners.map(([, y]) => at.y + fan.grip.y + y);
        const got = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        got.forEach((v, k) => expect(Math.abs(v - boxes[i]![k]!), `${side}, ${n} backs, back ${i}, edge ${k}: ${v} against ${boxes[i]![k]}`).toBeLessThan(0.05));
      });
    }
  }
});
