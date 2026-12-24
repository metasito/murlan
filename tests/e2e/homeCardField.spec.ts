// tests/e2e/homeCardField.spec.ts — home's hand of cards, as it is really turned.
// tests/ui-rules/homeCardField.test.ts pins the composition's numbers; what only a rendered page
// settles is whether a finger, a key and a press each bring the right card to the front, and whether
// the hand then stands still.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp } from "./helpers/navigation";
import { settled } from "./helpers/settle";
import { it as copy } from "../../locales/it";

const LANDSCAPE = { width: 844, height: 390 };
const HERO = '[data-testid="home-hero"]';
const TILE = '[data-testid="home-mode-tile"]';
const FRONT = '[data-testid="home-front-card"]';
const SETTLE_MS = 5_000;

const front = (page: Page, name: string) => expect(page.locator(HERO)).toHaveAttribute("aria-label", new RegExp(`^${name}`));

async function drag(page: Page, cards: number) {
  const box = (await page.locator(FRONT).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const travel = -cards * box.width * 0.85;
  const STEPS = 12;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= STEPS; i++) await page.mouse.move(x + (travel * i) / STEPS, y);
  await page.mouse.up();
}

test("a press, a drag and the arrow keys each bring their card to the front, and a drag plays nothing", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize(LANDSCAPE);
  await openApp(page, baseURL!);
  await front(page, copy["quickmatch.title"]);

  await page.locator(TILE).nth(1).click();
  await front(page, copy["lobby.titleVsBot"]);
  await page.keyboard.press("ArrowRight");
  await front(page, copy["lobby.titlePassPlay"]);
  await page.keyboard.press("ArrowRight");
  await front(page, copy["quickmatch.title"]);
  await page.keyboard.press("ArrowLeft");
  await front(page, copy["lobby.titlePassPlay"]);
  await settled(page, SETTLE_MS);

  await drag(page, 1);
  await front(page, copy["quickmatch.title"]);
  await settled(page, SETTLE_MS);
  await drag(page, -1);
  await front(page, copy["lobby.titlePassPlay"]);
  expect(new URL(page.url()).pathname, "a drag opened something").toBe("/");

  await settled(page, SETTLE_MS);
  await page.locator(FRONT).click();
  await page.waitForURL(/\/lobby\?mode=local/);
});

test("the pictures are out of the accessibility tree and each waiting card is one named button", async ({ page, baseURL }) => {
  await page.setViewportSize(LANDSCAPE);
  await openApp(page, baseURL!);
  await expect(page.locator(TILE)).toHaveCount(3);
  for (const name of await page.locator(TILE).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))) expect(name).toBeTruthy();
  const exposed = await page.locator('[data-testid="home-play"] img').evaluateAll((els) => els.filter((el) => !el.closest('[aria-hidden="true"]')).length);
  expect(exposed, "pictures a reader can land on").toBe(0);
});
