// tests/e2e/pileBeaten.spec.ts — a beaten play turns, drops and darkens, on the views that flew.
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
const BEATEN = { drop: 9, rotateDeg: -7, shade: "rgba(0, 0, 0, 0.16)" };

async function botPlays(page: Page) {
  await page.evaluate(() => (globalThis as unknown as { murlanBotMove: () => void }).murlanBotMove());
  await page.locator('[data-testid="flying-cards"]').waitFor({ state: "attached", timeout: 15_000 });
  await page.locator('[data-testid="flying-cards"]').waitFor({ state: "detached", timeout: 15_000 });
}

test("the beaten play turns and darkens, on the cards that landed", async ({ page, baseURL }) => {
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
    const m = new DOMMatrixReadOnly(style.transform === "none" ? undefined : style.transform);
    const flew = (window as unknown as { __flew: Set<Element> }).__flew;
    const cards = [...group.querySelectorAll('[data-testid="pile-card"]')];
    return {
      rotateDeg: (Math.atan2(m.b, m.a) * 180) / Math.PI,
      dx: m.e,
      drop: m.f,
      opacity: Number(style.opacity),
      filter: style.filter,
      cards: cards.length,
      landed: cards.filter((el) => flew.has(el)).length,
      shades: [...group.querySelectorAll('[data-testid="beaten-shade"]')].map((el) => {
        const s = getComputedStyle(el);
        return { color: s.backgroundColor, opacity: Number(s.opacity) };
      }),
    };
  });

  expect(seen.cards, "a card was played and beaten").toBeGreaterThan(0);
  expect(seen.landed, "the beaten cards are the views that flew").toBe(seen.cards);
  expect(Math.abs(seen.rotateDeg - BEATEN.rotateDeg), `turned ${seen.rotateDeg.toFixed(2)}deg`).toBeLessThan(1);
  expect(Math.abs(seen.drop - BEATEN.drop), `dropped ${seen.drop.toFixed(2)}pt`).toBeLessThan(1);
  expect(Math.abs(seen.dx), `drifted ${seen.dx.toFixed(2)}pt sideways`).toBeLessThan(1);
  expect(seen.opacity).toBe(1);
  expect(seen.filter).toBe("none");
  expect(seen.shades, "one shade per card").toHaveLength(seen.cards);
  for (const s of seen.shades) {
    expect(s.color).toBe(BEATEN.shade);
    expect(s.opacity).toBe(1);
  }
});
