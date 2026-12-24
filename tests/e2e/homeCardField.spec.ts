// tests/e2e/homeCardField.spec.ts — home's hand of cards, as it is really turned.
// tests/ui-rules/homeCardField.test.ts pins the composition's numbers; what only a rendered page
// settles is whether a finger, a key and a press each bring the right card to the front, and whether
// the hand then stands still.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, openWay } from "./helpers/navigation";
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

test("the bots' room is set, left by the way it was entered, and stands as it was set on the next visit", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(LANDSCAPE);
  await openApp(page, baseURL!);
  const two = page.getByRole("radio", { name: copy["lobby.playerCountOptionA11yLabel"].replace("{{n}}", "2") });

  await openWay(page, copy["lobby.titleVsBot"]);
  await page.waitForURL(/\/lobby\?mode=bot/);
  await two.click();
  await page.getByRole("button", { name: copy["common.back"] }).click();
  await expect(page).toHaveURL(`${baseURL}/`);
  await front(page, copy["lobby.titleVsBot"]);
  await settled(page, SETTLE_MS);

  await openWay(page, copy["lobby.titleVsBot"]);
  await page.waitForURL(/\/lobby\?mode=bot/);
  await expect(two).toBeChecked();
  await page.goBack();
  await expect(page).toHaveURL(`${baseURL}/`);
  await expect(page.locator(HERO)).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("button", { name: copy["lobby.start"] })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: copy["lobby.start"] }).click();
  await expect(page.getByTestId("game-table")).toBeVisible();
});

test("a press on the way into the room is not lost: back turns round, start deals", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(LANDSCAPE);
  await openApp(page, baseURL!);
  await page.locator(TILE).nth(1).click();
  await front(page, copy["lobby.titleVsBot"]);
  await settled(page, SETTLE_MS);
  const enterAnd = async (name: string) => {
    await page.evaluate(
      ([hero, label]) => {
        const press = (el: Element) => (el as HTMLElement).click();
        press(document.querySelector(hero)!);
        const look = () => {
          const key = [...document.querySelectorAll(`[role="button"][aria-label="${label}"], button[aria-label="${label}"]`)].find((el) => el.getClientRects().length > 0);
          if (key) press(key);
          else requestAnimationFrame(look);
        };
        look();
      },
      [HERO, name]
    );
  };

  await enterAnd(copy["common.back"]);
  await settled(page, SETTLE_MS);
  await expect(page.locator(HERO)).toBeVisible();
  expect(new URL(page.url()).pathname, "back was lost").toBe("/");

  await enterAnd(copy["lobby.start"]);
  await expect(page.getByTestId("game-table"), "start was lost").toBeVisible({ timeout: 30_000 });
});
