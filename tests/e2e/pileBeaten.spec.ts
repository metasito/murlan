// tests/e2e/pileBeaten.spec.ts — a beaten play fades out where it lies, on the views that flew.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { settled } from "./helpers/settle";

const VIEWPORT = { width: 844, height: 390 };
const LEAD = 2;
// Play runs down the seats. Singles only, each of Luan's over one of Besnik's: whatever Besnik leads, Luan beats.
const HOLDING = [
  ["5_hearts", "6_diamonds", "9_clubs"],
  ["4_clubs", "8_hearts", "J_spades"],
  ["3_clubs", "7_hearts", "10_spades"],
  ["5_spades", "6_hearts", "9_diamonds"],
];

async function botPlays(page: Page) {
  await page.evaluate(() => (globalThis as unknown as { murlanBotMove: () => void }).murlanBotMove());
  await page.locator('[data-testid="flying-cards"]').waitFor({ state: "attached", timeout: 15_000 });
  await page.locator('[data-testid="flying-cards"]').waitFor({ state: "detached", timeout: 15_000 });
}

test("the beaten play fades out where it lies, on the cards that landed", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize(VIEWPORT);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const flew = new Set<Element>();
    (window as unknown as { __flew: Set<Element> }).__flew = flew;
    const sample = () => {
      document.querySelectorAll('[data-testid="flying-cards"] [data-testid="pile-card"]').forEach((el) => flew.add(el));
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });

  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, turn: LEAD, holding: HOLDING }), { holdTurn: true });
  await botPlays(page);
  await botPlays(page);
  await page.getByTestId("pile-prev-layer").waitFor({ state: "attached", timeout: 5_000 });
  await settled(page, 1_500, '[data-testid="pile-area"]');

  const seen = await page.evaluate(() => {
    const group = document.querySelector('[data-testid="pile-prev-layer"]')!;
    const style = getComputedStyle(group);
    const flew = (window as unknown as { __flew: Set<Element> }).__flew;
    const cards = [...group.querySelectorAll('[data-testid="pile-card"]')];
    return {
      transform: style.transform,
      opacity: Number(style.opacity),
      cards: cards.length,
      landed: cards.filter((el) => flew.has(el)).length,
    };
  });

  expect(seen.cards, "a card was played and beaten").toBeGreaterThan(0);
  expect(seen.landed, "the beaten cards are the views that flew").toBe(seen.cards);
  expect(["none", "matrix(1, 0, 0, 1, 0, 0)"], "it leaves without moving").toContain(seen.transform);
  expect(seen.opacity).toBe(0);
});
