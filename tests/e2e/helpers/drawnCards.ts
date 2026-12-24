// Whether a card thrown from a hand is on the screen, face and all, the whole way to the pile.
import type { Page } from "@playwright/test";

const DRAWN = '[data-testid="game-table"] [data-testid="card-box"], [data-testid="seat-back"]';

/**
 * Counts the cards drawn on the table after every task that changes the page, so also between two frames, where a
 * commit that takes a card out of a hand before another draws it on its way would show. A card whose picture is not
 * in its place counts as missing.
 */
export async function countDrawnCards(page: Page): Promise<() => Promise<{ before: number; fewest: number; tasks: number }>> {
  await page.evaluate((drawn) => {
    // react-native-web draws a picture as the background of an image's first child, and none until the picture is known.
    const pictured = (box: Element) => [...box.children].every((e) => !(e instanceof HTMLDivElement) || !(e.firstElementChild instanceof HTMLDivElement) || e.firstElementChild.style.backgroundImage !== "");
    const count = () => [...document.querySelectorAll(drawn)].filter((e) => e.checkVisibility({ opacityProperty: true }) && pictured(e)).length;
    const seen = { before: count(), fewest: Infinity, tasks: 0 };
    (window as unknown as { __drawn: typeof seen }).__drawn = seen;
    new MutationObserver(() => {
      seen.tasks++;
      seen.fewest = Math.min(seen.fewest, count());
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  }, DRAWN);
  return () => page.evaluate(() => (window as unknown as { __drawn: { before: number; fewest: number; tasks: number } }).__drawn);
}
