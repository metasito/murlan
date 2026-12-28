import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { installVirtualClock, step, stepFrames, takeOver } from "./helpers/virtualClock";
import { belowCapsTable, botMove, pairsTable } from "./helpers/seededTables";
import { legalGioca } from "./helpers/bot.ts";
import { HAND_CARD_BOXES } from "./helpers/selectors.ts";
import { countDrawnCards } from "./helpers/drawnCards";

/**
 * The middle of a card's top edge as it is drawn. A hand card's stock runs on under the screen's edge, by a length no
 * viewer sees, and the flying card has none; a leaning card's bounding box slides sideways with that foot.
 */
const head = (card: Locator) =>
  card.evaluate((el) => {
    let drawn = new DOMMatrix();
    for (let e: Element | null = el; e; e = e.parentElement) {
      const { transform } = getComputedStyle(e);
      if (transform !== "none") drawn = new DOMMatrix(transform).multiply(drawn);
    }
    const { x, y, width, height } = el.getBoundingClientRect();
    const half = (el as HTMLElement).offsetHeight / 2;
    return { x: x + width / 2 - drawn.c * half, y: y + height / 2 - drawn.d * half };
  });
const centre = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

test("a thrown card's first frame is where the viewer last saw it", async ({ page, baseURL }) => {
  await installVirtualClock(page, 1259);
  await pairsTable(page, baseURL!);
  await takeOver(page);
  const hand = page.locator(HAND_CARD_BOXES);
  await hand.nth(0).click({ force: true, position: { x: 16, y: 30 } });
  await hand.nth(1).click({ force: true, position: { x: 16, y: 30 } });
  await step(page);
  const before = [await head(hand.nth(0)), await head(hand.nth(1))];
  await legalGioca(page).click({ force: true });
  await step(page);
  const flying = page.locator('[data-testid="flying-card"]');
  await expect(flying).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    const at = await head(flying.nth(i));
    expect(Math.hypot(at.x - before[i].x, at.y - before[i].y), `card ${i} starts in its own hand slot`).toBeLessThanOrEqual(2);
  }
});

const fanBoxes = async (page: import("@playwright/test").Page) => {
  const backs = await page.locator('[data-testid="seat-back"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  const width = page.viewportSize()!.width;
  const side = (x: number) => (x < width / 3 ? "left" : x > (2 * width) / 3 ? "right" : "top");
  const fans = new Map<string, { x0: number; y0: number; x1: number; y1: number; n: number }>();
  for (const b of backs) {
    const k = side(b.x + b.width / 2);
    const f = fans.get(k) ?? { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, n: 0 };
    fans.set(k, { x0: Math.min(f.x0, b.x), y0: Math.min(f.y0, b.y), x1: Math.max(f.x1, b.x + b.width), y1: Math.max(f.y1, b.y + b.height), n: f.n + 1 });
  }
  return fans;
};

test("an opponent's thrown card's first frame is its fan's centre, not its ring's, below the cap", async ({ page, baseURL }) => {
  await installVirtualClock(page, 1259);
  await belowCapsTable(page, baseURL!);
  await takeOver(page);
  const badges = (await page.locator('[data-testid="seat-card-count"]').allTextContents()).map(Number).sort();
  const drawn = [...(await fanBoxes(page)).values()].map((f) => f.n).sort();
  expect(drawn, "every fan draws its whole count: the seed is below the caps").toEqual(badges);
  await botMove(page);
  await step(page);
  const first = centre((await page.locator('[data-testid="flying-card"]').first().boundingBox())!);
  const fans = await fanBoxes(page);
  const nearest = Math.min(...[...fans.values()].map((f) => Math.hypot(first.x - (f.x0 + f.x1) / 2, first.y - (f.y0 + f.y1) / 2)));
  expect(nearest, "the throw starts at its fan's centre, as drawn on the throw's frame").toBeLessThanOrEqual(2);
});

test("on its first frame the flier paints above the hand slot and the fan it leaves", async ({ page, baseURL }) => {
  await installVirtualClock(page, 1259);
  await belowCapsTable(page, baseURL!);
  await takeOver(page);
  await botMove(page);
  await step(page);
  const flier = page.locator('[data-testid="flying-card"]').first();
  const clip = (await flier.boundingBox())!;
  const shown = await page.screenshot({ clip });
  await flier.evaluate((e) => ((e as HTMLElement).style.visibility = "hidden"));
  const hidden = await page.screenshot({ clip });
  await flier.evaluate((e) => ((e as HTMLElement).style.visibility = ""));
  expect(shown.equals(hidden), "hiding the flier changed nothing: something paints over it").toBe(false);
});

const throwUp = async (page: Page, card: Locator) => {
  const at = (await card.boundingBox())!;
  await page.mouse.move(at.x + 12, at.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x + 12, at.y - 40, { steps: 4 });
  await page.mouse.move(at.x + 12, at.y - 120, { steps: 4 });
  await step(page);
  await page.mouse.up();
};
const kingByKey = async (page: Page) => {
  await page.locator(HAND_CARD_BOXES).nth(9).click({ force: true, position: { x: 12, y: 30 } });
  await step(page);
  await legalGioca(page).click({ force: true });
};

for (const { thrown, open, play } of [
  { thrown: "your king by its key", open: pairsTable, play: kingByKey },
  { thrown: "your king by a drag", open: pairsTable, play: (page: Page) => throwUp(page, page.locator(HAND_CARD_BOXES).nth(9)) },
  { thrown: "an opponent's cards", open: belowCapsTable, play: botMove },
]) {
  test(`${thrown}: no card is missing or without its picture between the hand and the pile`, async ({ page, baseURL }) => {
    const faces = new Set<string>();
    page.on("requestfinished", (r) => void (r.url().includes("/cards/faces/") && faces.add(r.url())));
    await installVirtualClock(page, 1259);
    await open(page, baseURL!);
    // The deck comes over the real network while this clock stands still; a card thrown before it has shows its rank flat (cardBackHostViews.test.tsx).
    await expect.poll(() => faces.size, { timeout: 30_000 }).toBe(54);
    await takeOver(page);
    const drawn = await countDrawnCards(page);
    await play(page);
    await stepFrames(page, 60);
    await expect(page.locator('[data-testid="pile-area"] [data-testid="pile-card"]')).not.toHaveCount(0);
    const { before, fewest, tasks } = await drawn();
    expect(tasks, "the throw was watched").toBeGreaterThan(20);
    expect(fewest, "cards drawn at once, at the fewest").toBe(before);
  });
}
