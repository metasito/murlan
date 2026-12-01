// The table's HUD leaves every seat readable: the open standings, the round's result and a last
// card's badge each stand clear of what they used to cover (Impeccable F5, F13). Only a browser
// can say it: `react-test-renderer` runs no flexbox.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { driveGameToCompletion } from "./helpers/bot";
import { offlineSave, oneCardFromFinishing, resumeSaved } from "./helpers/offlineSeed";
import { atRest } from "./helpers/settle";
import { card } from "../support/game.ts";

type Box = { x: number; y: number; width: number; height: number };
const PHONES = [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
];
/** Layout rounds; a sub-pixel touch is not something anyone can see. */
const TOLERANCE = 1;
const SEATS = '[data-testid="top-seat"], [data-testid^="side-seat-"], [data-testid="seat-name"]';

const overlaps = (a: Box, b: Box) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > TOLERANCE &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > TOLERANCE;

async function boxes(page: Page, selector: string): Promise<Box[]> {
  return page.locator(selector).evaluateAll((els) =>
    els
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }))
  );
}

async function clearOfSeats(page: Page, what: string, selector: string, where: string) {
  const [panel] = await boxes(page, selector);
  expect(panel, `${where}: ${what} is not laid out`).toBeTruthy();
  const seats = await boxes(page, SEATS);
  expect(seats.length, `${where}: no seats measured`).toBeGreaterThanOrEqual(6);
  const hit = seats.filter((s) => overlaps(panel, s));
  expect(hit, `${where}: ${what} at ${JSON.stringify(panel)} covers ${JSON.stringify(hit)}`).toEqual([]);
}

test("the open standings cover no seat on four seats — phone landscape, 844 and 667", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, hand: 8, scores: { player_0: 3, player_1: 2, player_2: 1 } }), { holdTurn: true });
  for (const vp of PHONES) {
    await page.setViewportSize(vp);
    await atRest(page, '[data-testid="game-table"]');
    await page.getByTestId("score-pill").click();
    await atRest(page, '[data-testid="score-pill-plate"]');
    await clearOfSeats(page, "the open standings", '[data-testid="score-pill-plate"]', `${vp.width}×${vp.height}`);
    await page.getByTestId("score-pill").click();
    await atRest(page, '[data-testid="score-pill-plate"]');
  }
});

test("the round's result stands over the pile, clear of every seat", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  await page.setViewportSize(PHONES[0]);
  await resumeSaved(page, baseURL!, oneCardFromFinishing({ seats: 4, length: "match", last: card("5", "hearts") }));
  const result = page.getByTestId("notice-roundResult");
  await driveGameToCompletion(page, { isFinished: () => result.isVisible() });
  for (const vp of PHONES) {
    await page.setViewportSize(vp);
    await atRest(page, '[data-testid="round-result"]');
    await clearOfSeats(page, "the round's result", '[data-testid="notice-roundResult"]', `${vp.width}×${vp.height}`);
    const [panel] = await boxes(page, '[data-testid="notice-roundResult"]');
    const centre = panel.x + panel.width / 2;
    const table = (await boxes(page, '[data-testid="game-table"]'))[0];
    expect(Math.abs(centre - (table.x + table.width / 2)), `${vp.width}: the result is not on the felt's centre line`).toBeLessThan(table.width / 8);
  }
});

test("a last card's badge leaves the seat's initial readable", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await page.setViewportSize(PHONES[0]);
  const holding = [["3_hearts", "4_hearts", "6_clubs", "8_spades", "9_hearts"], ["10_clubs"], ["J_diamonds"], ["Q_clubs"]];
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, holding }), { holdTurn: true });
  await atRest(page, '[data-testid="game-table"]');
  const seats = await page.locator('[data-testid="seat-ring"]').evaluateAll((rings) =>
    rings.map((ring) => {
      const disc = ring.querySelector('[data-testid="seat-disc"]');
      const glyph = disc && [...disc.querySelectorAll("*")].find((e) => e.childElementCount === 0 && e.textContent?.trim());
      const badge = ring.querySelector('[data-testid="seat-card-count"]');
      const range = document.createRange();
      if (glyph) range.selectNodeContents(glyph);
      const r = (b: DOMRect | undefined) => b && { x: b.x, y: b.y, width: b.width, height: b.height };
      return { glyph: r(glyph ? range.getBoundingClientRect() : undefined), badge: r(badge?.getBoundingClientRect()), label: badge?.textContent ?? "" };
    })
  );
  expect(seats.length).toBe(3);
  for (const [i, s] of seats.entries()) {
    expect(s.glyph && s.badge, `seat ${i} draws no initial or no badge`).toBeTruthy();
    expect(s.label, `seat ${i}'s badge`).toBe("1");
    expect(overlaps(s.glyph!, s.badge!), `seat ${i}: the badge ${JSON.stringify(s.badge)} covers the initial ${JSON.stringify(s.glyph)}`).toBe(false);
  }
});
