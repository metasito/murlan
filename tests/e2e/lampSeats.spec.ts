// tests/e2e/lampSeats.spec.ts — the light that says whose turn it is lies at the seat on move, wherever the
// table laid that seat out, and every seat and hand stay on screen.
//
// The states come from `lib/captureStates.ts`, so this run and the iOS capture `app/capture.tsx` takes are
// of the same states. Chromium is the only renderer this spec reaches; `docs/agents/traps.md` has what that
// does and does not prove.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openCaptureState } from "./helpers/offlineSeed";
import { PHONES, type Phone } from "./helpers/phones";
import { setSafeArea } from "./helpers/safeArea";
import { HAND_CARD_BOXES, SEAT_LIT } from "./helpers/selectors";
import { installVirtualClock, jump, jumpingUnder, waitOnHeldClock } from "./helpers/virtualClock";
import { CAPTURE_STATES, type CaptureState } from "../../lib/captureStates";

type Side = CaptureState["side"];
type Point = { x: number; y: number };
interface Laid {
  /** The middle of each seat's ring, and of the viewer's hand as it lies unlifted. */
  seats: Record<Side, Point>;
  pile: Point;
  /** The one light that shines. */
  light: Point;
  /** The seats whose ring says the turn is theirs. */
  lit: string[];
}

/** Before each reading a poll takes: the held clock moves only when it is told to. */
const GLANCE_MS = 96;

test.beforeEach(async ({ page }) => {
  await installVirtualClock(page, 1);
  waitOnHeldClock(page);
});

const stateById = (id: string) => CAPTURE_STATES.find((s) => s.id === id)!;

/** Reduced motion: the light stands where it goes, and there is no deal to wait out. */
async function openStill(page: Page, baseURL: string, phone: Phone, state: CaptureState): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: phone.width, height: phone.height });
  await jumpingUnder(page, () => openCaptureState(page, baseURL, state), { navigates: true });
}

const laidOut = async (page: Page): Promise<Laid> => {
  await jump(page, GLANCE_MS);
  return page.evaluate(
    async ({ hand, seatLit }) => {
      const one = (sel: string) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (!el) throw new Error(`the table has no ${sel}`);
        return el;
      };
      const middle = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      };
      const ring = { top: "top-seat", left: "side-seat-left", right: "side-seat-right" };
      const rings = Object.entries(ring).map(([side, id]) => [side, one(`[data-testid="${id}"] [data-testid="seat-ring"]`)] as const);
      const unlifted = middle(one(hand));
      for (let n: Element | null = one(hand); n; n = n.parentElement) {
        const m = new DOMMatrix(getComputedStyle(n).transform);
        unlifted.x -= m.e;
        unlifted.y -= m.f;
      }
      const lights = [...document.querySelectorAll('[data-testid="turn-light"], [data-testid="hand-light"]')];
      let light;
      if (lights.length > 0) {
        const shining = lights.filter((l) => Number(getComputedStyle(l).opacity) > 0.99);
        if (shining.length !== 1) throw new Error(`${shining.length} of the table's turn lights shine`);
        light = middle(shining[0]);
      } else {
        const trace = (window as unknown as { murlanTrace: { start(): void; frames: { lamp?: { x: number; y: number } | null }[] } }).murlanTrace;
        trace.start();
        for (let i = 0; i < 2; i++) await window.murlanJump(16);
        light = trace.frames.at(-1)?.lamp;
        if (!light) throw new Error("the table has no light on the seat on move");
      }
      return {
        seats: { ...Object.fromEntries(rings.map(([side, el]) => [side, middle(el)])), bottom: unlifted } as Record<"top" | "left" | "right" | "bottom", { x: number; y: number }>,
        pile: middle(one('[data-testid="pile-area"]')),
        light: { x: light.x, y: light.y },
        lit: rings.filter(([, el]) => el.getAttribute(seatLit) === "true").map(([side]) => side),
      };
    },
    { hand: '[data-testid="hand-zone"]', seatLit: SEAT_LIT }
  );
};

/** "To the nearest point." */
const NEAREST_PT = 0.5;
/** Of the way from a seat to the pile, the furthest in its light may lie; measured 0.03 to 0.23 over both tables. */
const INWARD_MAX = 0.25;
/** Of the window's height, the furthest a side seat's light may lie above or below it; measured 0 and 0.016. */
const ASIDE_MAX = 0.02;

/** What is wrong with where the light lies for `side` on move, or null. */
function astray({ seats, pile, light, lit }: Laid, side: Side, height: number): string | null {
  const seat = seats[side];
  const across = side === "left" || side === "right";
  const [way, aside] = across ? [(light.x - seat.x) / (pile.x - seat.x), light.y - seat.y] : [(light.y - seat.y) / (pile.y - seat.y), light.x - seat.x];
  const room = across ? height * ASIDE_MAX : NEAREST_PT;
  const said = lit.join() === (side === "bottom" ? "" : side);
  return said && way > 0 && way <= INWARD_MAX && Math.abs(aside) <= room
    ? null
    : `the ${side} seat is on move; lit: "${lit}", its light ${way.toFixed(3)} of the way to the pile and ${aside.toFixed(1)} pt aside of ${room.toFixed(1)}`;
}

/** One failure leaves the other states of its table still judged. */
const soft = expect.configure({ soft: true });

const expectLightOn = (page: Page, side: Side, where: string) =>
  soft.poll(async () => astray(await laidOut(page), side, page.viewportSize()!.height), { message: where, timeout: 10_000 }).toBeNull();

for (const phone of PHONES) {
  test(`${phone.name}: the turn's light lies at the seat on move, and every seat and hand stay on screen, in every capture state`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    for (const state of CAPTURE_STATES) {
      const at = `${phone.name}, ${state.id}`;
      await openStill(page, baseURL!, phone, state);
      await expectLightOn(page, state.side, at);

      const boxes = await page.evaluate((handBoxes) => {
        const rects = (sel: string) =>
          [...document.querySelectorAll(sel)].map((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, w: r.width };
          });
        return { seats: rects('[data-testid="top-seat"], [data-testid="side-seat-left"], [data-testid="side-seat-right"]'), cards: rects(handBoxes) };
      }, HAND_CARD_BOXES);

      soft(boxes.cards.length, `${at}: the viewer's own hand did not render`).toBeGreaterThan(0);
      for (const c of boxes.cards) {
        soft(c.right, `${at}: a hand card sits off the left edge`).toBeGreaterThan(0);
        soft(c.left, `${at}: a hand card sits off the right edge`).toBeLessThan(phone.width);
        soft(c.top, `${at}: a hand card sits below the bottom edge`).toBeLessThan(phone.height);
      }
      soft(boxes.seats, `${at}: a four-player table draws three opponents`).toHaveLength(3);
      for (const s of boxes.seats) {
        soft(s.w, `${at}: a seat rendered with no width`).toBeGreaterThan(0);
        soft(s.right, `${at}: a seat sits off the left edge`).toBeGreaterThan(0);
        soft(s.left, `${at}: a seat sits off the right edge`).toBeLessThan(phone.width);
      }
    }
  });
}

test("the light goes with its seat when the window changes under it", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const [small, , , large] = PHONES;
  await openStill(page, baseURL!, small, stateById("lamp-right"));
  await expectLightOn(page, "right", small.name);
  const before = await laidOut(page);

  await page.setViewportSize({ width: large.width, height: large.height });
  await expect.poll(async () => (await laidOut(page)).light.x - before.light.x, { message: "the floor: the right seat moved, and the light with it" }).toBeGreaterThan(100);
  await expectLightOn(page, "right", `${small.name}, then ${large.name}`);
});

/** As left/bottom/right: a cutout wider than the rail on the right edge, alone, then with the home bar. The table is centred until one edge's inset outgrows the rail, so these are the insets that move the seats. */
const ISLAND_INSETS = [[0, 0, 100], [0, 21, 120]] as const;

test("under the device's insets the light goes by the table's own box, not the window's, at every seat", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const phone = PHONES.find((p) => p.name === "iPhone 16 Pro")!;
  for (const side of ["bottom", "right", "top", "left"] as const) {
    await openStill(page, baseURL!, phone, stateById(`lamp-${side}`));
    for (const [left, bottom, right] of ISLAND_INSETS) {
      const where = `${side} under ${left}/${bottom}/${right} insets`;
      const before = await laidOut(page);
      await setSafeArea(page, left, bottom, right);
      await expect.poll(async () => (await laidOut(page)).seats.right.x, { message: `the floor: the insets moved the seats, ${where}` }).not.toBeCloseTo(before.seats.right.x, 0);
      await expectLightOn(page, side, where);
      const { light, pile } = await laidOut(page);
      if (side === "bottom") expect(Math.abs(light.x - pile.x), `${where}: the light at ${light.x.toFixed(1)}, the pile at ${pile.x.toFixed(1)}`).toBeLessThanOrEqual(NEAREST_PT);
    }
  }
});
