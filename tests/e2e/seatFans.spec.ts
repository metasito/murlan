// tests/e2e/seatFans.spec.ts — each opponent holds every card it has as one hand, held up before its medal under
// its figure's eyes, the left and right hands mirror images about the pile, and none creeps across relayouts. Where a hand
// lands is only knowable from a laid-out page: react-test-renderer never runs flexbox.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { tableScale } from "../../components/cardFaceModel";
import { seatDisc } from "../../components/seatLayout";
import { openSeededGame } from "./helpers/offlineSeed";

const VIEWPORT = { width: 844, height: 390 };
/** A two-seat deal hands out twenty-seven, so a hand of this many is one the game reaches, and longer than a four-seat deal's. */
const LONG_HAND = 21;
const SIDES = ["top", "left", "right"] as const;

interface Hand {
  side: (typeof SIDES)[number];
  drawn: number;
  badge: string;
  ring: { x: number; y: number };
  /** What the backs cover, as drawn. */
  box: { left: number; right: number; top: number; bottom: number };
}

async function hands(page: Page): Promise<{ pile: { x: number; y: number }; hands: Hand[] }> {
  return page.evaluate((sides) => {
    const pileBox = document.querySelector('[data-testid="pile-area"]')!.getBoundingClientRect();
    const out: Hand[] = [];
    for (const side of sides) {
      const seat = document.querySelector(side === "top" ? '[data-testid="top-seat"]' : `[data-testid="side-seat-${side}"]`);
      const backs = seat ? [...seat.querySelectorAll('[data-testid="seat-back"]')].map((el) => el.getBoundingClientRect()) : [];
      if (!seat || backs.length === 0) continue;
      const ring = seat.querySelector('[data-testid="seat-ring"]')!.getBoundingClientRect();
      out.push({
        side,
        drawn: backs.length,
        badge: seat.querySelector('[data-testid="seat-card-count"]')?.textContent?.trim() ?? "",
        ring: { x: ring.left + ring.width / 2, y: ring.top + ring.height / 2 },
        box: {
          left: Math.min(...backs.map((r) => r.left)),
          right: Math.max(...backs.map((r) => r.right)),
          top: Math.min(...backs.map((r) => r.top)),
          bottom: Math.max(...backs.map((r) => r.bottom)),
        },
      });
    }
    return { pile: { x: pileBox.left + pileBox.width / 2, y: pileBox.top + pileBox.height / 2 }, hands: out };
  }, SIDES);
}

/** The depth row of every back's drawn matrix: elements 2, 6, 10 and 14 of its `matrix3d`; a 2D `matrix` has no depth. */
const depthRows = (page: Page) =>
  page.locator('[data-testid="seat-back"]').evaluateAll((backs) =>
    backs.map((el) => {
      const drawn = getComputedStyle(el).transform;
      if (drawn.startsWith("matrix(")) return [0, 0, 1, 0];
      const matrix = /^matrix3d\((.*)\)$/.exec(drawn)?.[1]?.split(",").map(Number) ?? [];
      return [2, 6, 10, 14].map((i) => matrix[i]);
    })
  );

const centre = (b: Hand["box"]) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });

test.describe("the opponents' hands", () => {
  for (const [seats, count] of [[2, LONG_HAND], [4, 13]] as const) {
    test(`draw every card of a ${count}-card hand at a ${seats}-seat table, as the badge counts it`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(VIEWPORT);
      await openSeededGame(page, baseURL!, seats, count);
      await page.waitForTimeout(1_500);
      const { hands: seen } = await hands(page);
      expect(seen.map((h) => h.side).sort()).toEqual(seats === 2 ? ["top"] : ["left", "right", "top"]);
      for (const hand of seen) expect({ side: hand.side, drawn: hand.drawn, badge: hand.badge }).toEqual({ side: hand.side, drawn: count, badge: String(count) });
      // Safari sorts tilted siblings by depth over their paint order; Chromium draws both alike, so only the matrix tells.
      expect(await depthRows(page), "every back lies in the page's plane").toEqual(Array(count * (seats - 1)).fill([0, 0, 1, 0]));
    });
  }

  test("are held before their medals, mirror left and right about it, and do not creep", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(VIEWPORT);
    await openSeededGame(page, baseURL!, 4);
    await page.waitForTimeout(1_500);

    const first = await hands(page);
    const by = Object.fromEntries(first.hands.map((h) => [h.side, h])) as Record<Hand["side"], Hand>;
    expect(Object.keys(by).sort()).toEqual(["left", "right", "top"]);
    expect(Math.abs(centre(by.top.box).x - by.top.ring.x), "the top hand is centred on its ring").toBeLessThanOrEqual(1);
    for (const { side, box, ring } of first.hands) {
      const disc = seatDisc(tableScale(VIEWPORT), side);
      expect(Math.abs(centre(box).x - ring.x), `the ${side} hand is held before its own medal`).toBeLessThan(disc / 8);
      expect(box.top - ring.y, `the ${side} hand leaves its figure's eyes free`).toBeGreaterThan(0.18 * disc);
      expect(box.top - ring.y, `the ${side} hand covers its figure's collar`).toBeLessThan(0.5 * disc);
    }

    const [l, r] = [by.left.box, by.right.box];
    const mirror = { left: 2 * first.pile.x - r.right, right: 2 * first.pile.x - r.left, top: r.top, bottom: r.bottom };
    for (const edge of ["left", "right", "top", "bottom"] as const)
      expect(Math.abs(l[edge] - mirror[edge]), `the right hand is the left's mirror about the pile (${edge}: ${l[edge].toFixed(1)} against ${mirror[edge].toFixed(1)})`).toBeLessThanOrEqual(1);

    for (const size of [{ width: 900, height: 420 }, VIEWPORT, { width: 700, height: 380 }, VIEWPORT]) {
      await page.setViewportSize(size);
      await page.waitForTimeout(400);
    }
    const again = await hands(page);
    for (const hand of again.hands) {
      const was = centre(by[hand.side].box);
      const now = centre(hand.box);
      expect(Math.abs(now.x - was.x) + Math.abs(now.y - was.y), `the ${hand.side} hand crept across relayouts`).toBeLessThanOrEqual(1);
    }
  });
});
