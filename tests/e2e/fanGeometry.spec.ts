// tests/e2e/fanGeometry.spec.ts — `heldFan` bakes a seat's hand into one matrix a back, because React Native has no
// `preserve-3d`. The browser holds the same hand here as nested 3D elements under one camera, and every back must stand
// where `heldFan`'s corners put it.
import { test, expect } from "./fixtures";
import { FAN, heldFan } from "../../components/fanGeometry";
import { keyScale } from "../../components/seatLayout";

const GRIP = { x: 300, y: 300 };

test("each back of every seat's hand stands where one camera over a held fan sees it", async ({ page }) => {
  await page.setContent(`<div id=t style="position:absolute;left:${GRIP.x}px;top:${GRIP.y}px;width:0;height:0"></div>`);
  const u = keyScale(1);
  for (const side of ["top", "left", "right"] as const) {
    for (const n of [2, 4, 13, 18]) {
      const { backs } = heldFan(side, n, 1);
      const boxes = await page.evaluate(
        ({ turns, w, h, foot, depth, pitch, yaw, thick }) => {
          const table = document.getElementById("t")!;
          table.innerHTML = "";
          const node = (parent: HTMLElement, css: string) => {
            const el = document.createElement("div");
            el.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0;${css}`;
            return parent.appendChild(el);
          };
          const camera = node(table, `perspective:${depth}px;perspective-origin:0 0`);
          const leant = node(camera, `transform-style:preserve-3d;transform:rotateX(${-pitch}deg)`);
          const hand = node(leant, `transform-style:preserve-3d;transform:rotateY(${yaw}deg)`);
          return turns.map((turn, i) => {
            const held = node(hand, `transform-style:preserve-3d;transform:translateZ(${i * thick}px) rotate(${turn}deg)`);
            const r = node(held, `width:${w}px;height:${h}px;left:${-w / 2}px;top:${(foot - 1) * h}px`).getBoundingClientRect();
            return [r.left, r.top, r.right, r.bottom];
          });
        },
        {
          turns: backs.map((back) => back.turn),
          w: backs[0]!.w,
          h: backs[0]!.h,
          foot: FAN.foot,
          depth: FAN.perspective * u,
          pitch: FAN.pitch,
          yaw: side === "top" ? FAN.top.yaw : (side === "right" ? -1 : 1) * FAN.side.yaw,
          thick: FAN.thick * u,
        }
      );
      backs.forEach((back, i) => {
        const xs = back.corners.map(([x]) => GRIP.x + x);
        const ys = back.corners.map(([, y]) => GRIP.y + y);
        const got = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        got.forEach((v, k) => expect(Math.abs(v - boxes[i]![k]!), `${side}, ${n} backs, back ${i}, edge ${k}: ${v} against ${boxes[i]![k]}`).toBeLessThan(0.05));
      });
    }
  }
});
