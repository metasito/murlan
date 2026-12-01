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
  await context.close();
});

test("under reduced motion nothing in the placeholder animates", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce", viewport: PORTRAIT });
  const page = await context.newPage();
  await page.goto(baseURL!);
  const running = await page.locator("#first-paint, #first-paint *").evaluateAll((els) =>
    els.filter((el) => getComputedStyle(el).animationName !== "none" || getComputedStyle(el).transitionDuration !== "0s").length
  );
  expect(running).toBe(0);
  await context.close();
});

test("once the app mounts the placeholder is gone", async ({ page, baseURL }) => {
  await page.setViewportSize(PORTRAIT);
  await openApp(page, baseURL!);
  await expect(page.locator("#first-paint")).toBeHidden();
});
