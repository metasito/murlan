// The notification banner, in landscape, stands beside the across seat and never over it. Only a
// browser can say it: `react-test-renderer` runs no flexbox.
//
// The banner is always laid out, a raised one only fades and slides in to the same box, so the
// resting box is read with the slide's transform taken off.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { BANNER_MIN_W } from "../../components/bannerFit";
import { PHONES } from "./helpers/phones";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { atRest } from "./helpers/settle";

type Box = { x: number; y: number; width: number; height: number };
const BANNER = '[data-testid="notification-banner"]';
const ACROSS = ['[data-testid="top-seat"] [data-testid="seat-disc"]', '[data-testid="top-seat"] [data-testid="seat-name"]', '[data-testid="top-seat"] [data-testid="seat-back"]'];

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function boxes(page: Page, selector: string): Promise<Box[]> {
  return page.locator(selector).evaluateAll((els) =>
    els
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }))
  );
}

test("the banner does not cover the across seat's avatar, name or fan, on every phone", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, hand: 8 }), { holdTurn: true });
  await page.addStyleTag({ content: `${BANNER} { transform: none !important; }` });
  for (const phone of PHONES) {
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await atRest(page, '[data-testid="game-table"]');
    const [banner] = await boxes(page, BANNER);
    expect(banner, `${phone.name}: the banner is not laid out`).toBeTruthy();
    expect(banner.width, `${phone.name}: the banner is too narrow for its text`).toBeGreaterThanOrEqual(BANNER_MIN_W);
    for (const selector of ACROSS) {
      const seen = await boxes(page, selector);
      expect(seen.length, `${phone.name}: ${selector} not measured`).toBeGreaterThan(0);
      const hit = seen.filter((s) => overlaps(banner, s));
      expect(hit, `${phone.name}: the banner at ${JSON.stringify(banner)} covers ${selector} ${JSON.stringify(hit)}`).toEqual([]);
    }
  }
});
