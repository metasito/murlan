// tests/e2e/fanGeometry.spec.ts — the owner's mockup (#2192) draws a hand with a chain of CSS transforms the browser
// composes; `heldFan` bakes that chain into one matrix a back. The browser lays out the mockup's own chain here, and
// every back's box must stand where `heldFan`'s corners put it, the cards at `FAN_SIZE` of the owner's size.
import { test, expect } from "./fixtures";
import { FAN, FAN_SIZE, heldFan } from "../../components/fanGeometry";

const RING = { top: { x: 422, y: 64 }, left: { x: 112, y: 168 }, right: { x: 732, y: 168 } };

test("each back of every seat's hand stands where the mockup's own CSS chain puts it", async ({ page }) => {
  await page.setContent(`<div id=t style="position:absolute;left:0;top:0;width:844px;height:390px"></div>`);
  for (const side of ["top", "left", "right"] as const) {
    for (const n of [1, 4, 13, 18]) {
      const boxes = await page.evaluate(
        ([S, side, n]) => {
          const PILE = { x: 422, y: 176 };
          const RING: Record<string, { x: number; y: number }> = { top: { x: 422, y: 64 }, left: { x: 112, y: 168 }, right: { x: 732, y: 168 } };
          const SEAT_ANGLE: Record<string, number> = { top: 0, left: -90, right: 90 };
          const GRIP = 0.13, FULL = 13, OPEN = 1.5;
          const rad = (d: number) => (d * Math.PI) / 180;
          const cardStep = (n: number) => (n < 2 ? 0 : Math.min((S.spread / (FULL - 1)) * OPEN, S.spread / (n - 1)));
          const gripPoint = (side: string) => {
            const r = RING[side]!, dx = PILE.x - r.x, dy = PILE.y - r.y, L = Math.hypot(dx, dy);
            return { x: r.x + (dx / L) * S.distance, y: r.y + (dy / L) * S.distance, toPile: L - S.distance };
          };
          const step = cardStep(n), half = ((n - 1) / 2) * step || 1;
          const mirrored = S.mirror && side === "right", sign = mirrored ? -1 : 1;
          const gp = gripPoint(side);
          const D = S.seatCam ? gripPoint("top").toPile : gp.toPile;
          const cam = `translate(0px, ${D}px) perspective(${S.perspective}px) translate(0px, ${-D}px)`;
          const raise = S.cardH * GRIP * Math.sin(rad(S.rotateX)) + 0.5;
          const hold = `translateZ(${raise}px) rotateX(${-S.rotateX}deg) rotateY(${sign * S.rotateY}deg) rotateZ(${sign * S.rotateZ}deg)`;
          const h = S.cardH, w = h * (27 / 48), g = h * GRIP;
          const table = document.getElementById("t")!;
          table.innerHTML = "";
          const seat = document.createElement("div");
          seat.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;transform:translate(${gp.x}px, ${gp.y}px) rotate(${SEAT_ANGLE[side]}deg)`;
          table.appendChild(seat);
          const out: number[][] = [];
          for (let i = 0; i < n; i++) {
            const t = (i - (n - 1) / 2) * step;
            const phi = -S.wrap * (t / Math.max(half, step * 6));
            const gx = S.arc * Math.sin(rad(t)), gy = S.arc * (1 - Math.cos(rad(t)));
            const gz = -Math.abs(gx) * Math.sin(rad(phi)) * Math.sign(t);
            const card = document.createElement("div");
            Object.assign(card.style, {
              position: "absolute",
              width: `${w}px`,
              height: `${h}px`,
              left: `${-w / 2}px`,
              top: `${-(h - g)}px`,
              transformOrigin: `${w / 2}px ${h - g}px`,
              transform: `${cam} ${hold} translate3d(${gx}px, ${gy}px, ${gz}px) rotateY(${phi}deg) rotate(${t}deg)`,
            });
            seat.appendChild(card);
            const r = card.getBoundingClientRect();
            out.push([r.left, r.top, r.right, r.bottom]);
          }
          return mirrored ? out.reverse() : out;
        },
        [{ ...FAN, cardH: FAN.cardH * FAN_SIZE, arc: FAN.arc * FAN_SIZE, perspective: FAN.perspective * FAN_SIZE }, side, n] as const
      );
      const fan = heldFan(side, n, 1);
      fan.backs.forEach((back, i) => {
        const xs = back.corners.map(([x]) => RING[side].x + fan.grip.x + x);
        const ys = back.corners.map(([, y]) => RING[side].y + fan.grip.y + y);
        const got = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        got.forEach((v, k) => expect(Math.abs(v - boxes[i]![k]!), `${side}, ${n} backs, back ${i}, edge ${k}: ${v} against ${boxes[i]![k]}`).toBeLessThan(0.05));
      });
    }
  }
});
