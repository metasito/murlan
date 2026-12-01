// tests/e2e/firstPaint.spec.ts — a slow phone sees the felt and the logo before the JS bundle
// has run, and sees them replaced once the app mounts.
import { test, expect } from "./fixtures";
import { openApp } from "./helpers/navigation";

const PORTRAIT = { width: 390, height: 844 };

test("with scripts blocked, the built page paints the felt and the logo", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: PORTRAIT });
  const page = await context.newPage();
  await page.goto(baseURL!);
  const placeholder = page.locator("#first-paint");
  await expect(placeholder).toBeVisible();
  const logo = placeholder.locator("img");
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  const box = (await logo.boundingBox())!;
  expect(box.width).toBeGreaterThan(200);
  expect(Math.abs(box.x + box.width / 2 - PORTRAIT.width / 2)).toBeLessThan(2);
  const felt = await placeholder.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(felt).toContain("linear-gradient");
  const message = page.locator("noscript");
  await expect(message).toBeVisible();
  const covered = await message.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== el;
  });
  expect(covered, "the noscript message sits under the placeholder").toBe(false);
  await context.close();
});

test("under reduced motion nothing in the placeholder animates", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce", viewport: PORTRAIT });
  const page = await context.newPage();
  await page.goto(baseURL!);
  const running = await page.locator("#first-paint, #first-paint *").evaluateAll((els) =>
    els.length === 0 ? -1 : els.filter((el) => getComputedStyle(el).animationName !== "none" || getComputedStyle(el).transitionDuration !== "0s").length
  );
  expect(running, "-1 means the placeholder is missing").toBe(0);
  await context.close();
});

test("once the app mounts the placeholder is gone", async ({ page, baseURL }) => {
  await page.setViewportSize(PORTRAIT);
  await openApp(page, baseURL!);
  await expect(page.locator("#first-paint")).toBeAttached();
  await expect(page.locator("#first-paint")).toBeHidden();
});

for (const viewport of [PORTRAIT, { width: 844, height: 390 }]) {
  test(`the placeholder logo sits where home draws it at ${viewport.width}x${viewport.height}`, async ({ browser, baseURL }) => {
    const bare = await browser.newContext({ javaScriptEnabled: false, viewport });
    const barePage = await bare.newPage();
    await barePage.goto(baseURL!);
    const before = (await barePage.locator("#first-paint img").boundingBox())!;
    await bare.close();

    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await openApp(page, baseURL!);
    const logo = page.locator("#root [role=img]").first();
    await expect
      .poll(async () => {
        const now = (await logo.boundingBox())!;
        return Math.max(...(["x", "y", "width", "height"] as const).map((key) => Math.abs(before[key] - now[key])));
      }, { message: "the home logo, once its entrance settles, is where the placeholder was" })
      .toBeLessThanOrEqual(3);
    await context.close();
  });
}
