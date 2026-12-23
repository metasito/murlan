import type { Page } from "@playwright/test";

/** The window at its new size, and the frame in which the layout answers it drawn. */
export async function resized(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.waitForFunction((width) => window.innerWidth === width, width);
  await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
}
