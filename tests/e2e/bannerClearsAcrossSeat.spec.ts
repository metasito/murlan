// The notification banner, in landscape, never covers the across seat where it stands beside it,
// and stands where it always did where beside would leave its text no room
// (tests/tooling/bannerTextFit.test.ts). Only a browser can say it: `react-test-renderer` runs no
// flexbox.
//
// The banner is always laid out, a raised one only fades and slides in to the same box, so the
// resting box is read with the slide's transform taken off.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { BANNER_MIN_W, BANNER_SIDE } from "../../components/bannerFit";
import { bannerPlace } from "../../components/tableFrame";
import { tableLayout } from "../../components/tableLayout";
import { PHONES } from "./helpers/phones";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { atRest } from "./helpers/settle";

type Box = { x: number; y: number; width: number; height: number };
const BANNER = '[data-testid="notification-banner"]';
const ACROSS = ['[data-testid="top-seat"] [data-testid="seat-disc"]', '[data-testid="top-seat"] [data-testid="seat-name"]', '[data-testid="top-seat"] [data-testid="seat-back"]'];
const TOLERANCE = 1;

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

test("the banner stands clear of the across seat where it is beside it, and where it always stood elsewhere", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, hand: 8 }), { holdTurn: true });
  await page.addStyleTag({ content: `${BANNER} { transform: none !important; }` });
  for (const phone of PHONES) {
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await atRest(page, '[data-testid="game-table"]');
    const [banner] = await boxes(page, BANNER);
    expect(banner, `${phone.name}: the banner is not laid out`).toBeTruthy();
    const layout = tableLayout({ width: phone.width, height: phone.height, insets: { top: 0, left: 0, right: 0, bottom: 0 } });
    const beside = bannerPlace(layout, 0, BANNER_MIN_W).left !== undefined;
    if (!beside) {
      expect(Math.abs(banner.x - BANNER_SIDE), `${phone.name}: the banner leaves its band's left`).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(banner.width - (phone.width - 2 * BANNER_SIDE)), `${phone.name}: the banner is not its full width`).toBeLessThanOrEqual(TOLERANCE);
      continue;
    }
    expect(banner.width, `${phone.name}: the banner is too narrow for its text`).toBeGreaterThanOrEqual(BANNER_MIN_W);
    for (const selector of ACROSS) {
      const seen = await boxes(page, selector);
      expect(seen.length, `${phone.name}: ${selector} not measured`).toBeGreaterThan(0);
      const hit = seen.filter((s) => overlaps(banner, s));
      expect(hit, `${phone.name}: the banner at ${JSON.stringify(banner)} covers ${selector} ${JSON.stringify(hit)}`).toEqual([]);
    }
  }
});
