// Whether a card thrown from a hand is on the screen, face and all, the whole way to the pile.
import type { Page } from "@playwright/test";

const DRAWN = '[data-testid="card-box"], [data-testid="seat-back"]';

/**
 * Resolves once the paper a thrown card is drawn on has come and can be drawn. Call before the page is opened. The
 * pictures come over the real network while the page's clock stands still, so a throw would race the first of them.
 */
export function cardPaper(page: Page): () => Promise<void> {
  const came = page.waitForEvent("requestfinished", (request) => /\/cards\/stock\./.test(request.url()));
  return async () => {
    await page.evaluate(async (src) => {
      await Object.assign(new Image(), { src }).decode();
      await window.murlanRealFrame();
    }, (await came).url());
  };
}

/**
 * Counts the cards drawn on the table, or `on` another ground, after every task that changes the page, so also between two frames, where a
 * commit that takes a card out of a hand before another draws it on its way would show. A card whose picture is not
 * in its place counts as missing.
 */
export async function countDrawnCards(page: Page, on = "game-table"): Promise<() => Promise<{ before: number; fewest: number; tasks: number }>> {
  await page.evaluate(([drawn, on]) => {
    // react-native-web draws a picture as the background of an image's first child, and none until the picture is known.
    const pictured = (box: Element) => [...box.children].every((e) => !(e instanceof HTMLDivElement) || !(e.firstElementChild instanceof HTMLDivElement) || e.firstElementChild.style.backgroundImage !== "");
    const count = () => [...document.querySelectorAll(`[data-testid="${on}"] :is(${drawn})`)].filter((e) => e.checkVisibility({ opacityProperty: true }) && pictured(e)).length;
    const seen = { before: count(), fewest: Infinity, tasks: 0 };
    (window as unknown as { __drawn: typeof seen }).__drawn = seen;
    new MutationObserver(() => {
      seen.tasks++;
      seen.fewest = Math.min(seen.fewest, count());
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  }, [DRAWN, on]);
  return () => page.evaluate(() => (window as unknown as { __drawn: { before: number; fewest: number; tasks: number } }).__drawn);
}
