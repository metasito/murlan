// tests/e2e/turnedTouch.spec.ts — an upright phone draws the app sideways (ADR-0037), and a finger
// still reaches what it is on: `lib/device/turned.ts` answers touches and rects in the turned page's places.
import { test, expect } from "./fixtures";
import { openSeededGame } from "./helpers/offlineSeed";
import { atRest } from "./helpers/settle";
import { HAND_ZONE } from "./helpers/selectors";

test("on an upright phone a tap chooses the card under the finger, and a pull towards the table lifts it", async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "it-IT", reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const finger = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
    await openSeededGame(page, baseURL!, 4);
    await atRest(page, HAND_ZONE);
    // The first card of the hand: its index is at the screen's right edge of it, towards the table.
    const card = page.locator('[data-testid="hand-row"] [data-testid^="hand-card-"] [data-testid="card-box"]').first();
    const lying = (await card.boundingBox())!;
    expect(lying.width, "the card is not drawn sideways").toBeGreaterThan(lying.height);
    const at = { x: lying.x + lying.width - 16, y: lying.y + 10 };

    await page.touchscreen.tap(at.x, at.y);
    await expect.poll(async () => (await card.boundingBox())!.x, { message: "the tapped card does not rise" }).toBeGreaterThan(lying.x + 4);

    await atRest(page, HAND_ZONE);
    await finger("touchStart", at.x, at.y);
    for (let k = 1; k <= 4; k++) await finger("touchMove", at.x + 24 * k, at.y);
    await expect(page.getByTestId("held-shadow").first()).toBeVisible();
    await finger("touchEnd");
  } finally {
    await context.close();
  }
});
