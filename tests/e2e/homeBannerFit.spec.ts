// tests/e2e/homeBannerFit.spec.ts — home with a banner raised still fits, in Albanian: the longest
// notice wraps whole, no mode tile or bottom-row button is cut by a scroller or the window, standing
// on an iPhone SE and lying on the stage. Only a browser runs flexbox.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { installVirtualClock, stepFrames, stepUntil, takeOver } from "./helpers/virtualClock";
import { OFFLINE_SAVE_KEY, TUTORIAL_SEEN_KEY } from "../../lib/storageKeys";
import { sq } from "../../locales/sq";

const SEED = 1255;
const SIZES = [
  { width: 375, height: 667 },
  { width: 874, height: 402 },
] as const;
const BANNER = '[data-testid="notification-banner"]';
const EPS = 1;
const SETTLE_FRAMES = 60;

/** What cuts the banner's message, a tile or a button: the window, or an ancestor that clips without scrolling to it. */
function measure(page: Page) {
  return page.evaluate(([bannerSel, eps]) => {
    const banner = document.querySelector(bannerSel)!;
    const cut: string[] = [];
    const clipped = (el: Element) => {
      const r = el.getBoundingClientRect();
      let bottom = Math.min(r.bottom, window.innerHeight);
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p);
        if (o.overflowY === "visible" || o.position === "absolute") continue;
        bottom = Math.min(bottom, p.getBoundingClientRect().bottom);
      }
      return r.bottom - bottom;
    };
    for (const el of document.querySelectorAll('[role="button"]')) {
      if (banner.contains(el) || el.getBoundingClientRect().height === 0) continue;
      const hidden = clipped(el);
      if (hidden > eps) cut.push(`${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 20)}: ${Math.round(hidden)}px cut off`);
    }
    for (const el of banner.querySelectorAll("*")) {
      if (getComputedStyle(el).getPropertyValue("-webkit-line-clamp") !== "none" && el.scrollHeight > el.clientHeight + eps) {
        cut.push(`banner text ellipsized: ${el.scrollHeight}px of text in ${el.clientHeight}px`);
      }
    }
    return cut;
  }, [BANNER, EPS] as const);
}

test("home with a raised banner fits in Albanian: tiles whole, bottom row on screen, the notice wrapped", async ({ browser, baseURL }) => {
  test.setTimeout(3 * 60_000);
  const failures: string[] = [];
  for (const viewport of SIZES) {
    const context = await browser.newContext({ locale: "sq-AL", viewport, deviceScaleFactor: 1, reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      await installVirtualClock(page, SEED);
      await page.addInitScript((key) => window.localStorage.setItem(key, "1"), TUTORIAL_SEEN_KEY);
      // A save no version of the app reads: home raises its game_info banner, the away summary's own component.
      await page.addInitScript((key) => window.localStorage.setItem(key, JSON.stringify({ version: 0 })), OFFLINE_SAVE_KEY);
      await page.goto(baseURL!);
      await takeOver(page);
      await stepUntil(page, () => page.getByRole("button", { name: sq["lobby.titleVsBot"], exact: true }).isVisible(), "the home menu");
      await stepUntil(page, () => page.evaluate((sel) => (document.querySelector(sel)?.getBoundingClientRect().top ?? -1) >= 0, BANNER), "the banner on the screen");
      await stepFrames(page, SETTLE_FRAMES);
      const cut = await measure(page);
      failures.push(...cut.map((c) => `${viewport.width}x${viewport.height} ${c}`));
    } finally {
      await context.close();
    }
  }
  expect(failures, "a raised banner makes home overflow").toEqual([]);
});
