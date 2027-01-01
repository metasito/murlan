// tests/e2e/homeCardField.spec.ts — home's hand of cards, as it is really turned.
// tests/ui-rules/homeCardField.test.ts pins the composition's numbers; what only a rendered page
// settles is whether a finger, a key and a press each bring the right card to the front, and whether
// the hand then stands still.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, openWay } from "./helpers/navigation";
import { tapPoint } from "./helpers/press";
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

test("a drag and the arrow keys each bring their card to the front and play nothing, and a press on one that waits goes into its room and comes back to it", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize(LANDSCAPE);
  await openApp(page, baseURL!, { flies: true });
  await front(page, copy["lobby.titleVsBot"]);

  await page.locator(TILE).first().click();
  await page.waitForURL(/\/lobby\?mode=local/);
  await page.getByRole("button", { name: copy["common.back"] }).click();
  await front(page, copy["lobby.titlePassPlay"]);
  await settled(page, SETTLE_MS);
  await page.keyboard.press("ArrowLeft");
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

test("a drag can select no words, and a field's own words can still be selected", async ({ page, baseURL }) => {
  await openApp(page, baseURL!);
  const selects = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).getPropertyValue("-webkit-user-select"));
  expect(await selects('[data-testid="home-play"]')).toBe("none");
  await page.goto(`${baseURL}/auth`);
  expect(await selects("input")).toBe("text");
});

test("the pictures are out of the accessibility tree and each waiting card is one named button", async ({ page, baseURL }) => {
  await page.setViewportSize(LANDSCAPE);
  await openApp(page, baseURL!, { flies: true });
  await expect(page.locator(TILE)).toHaveCount(3);
  for (const name of await page.locator(TILE).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))) expect(name).toBeTruthy();
  const exposed = await page.locator('[data-testid="home-play"] img').evaluateAll((els) => els.filter((el) => !el.closest('[aria-hidden="true"]')).length);
  expect(exposed, "pictures a reader can land on").toBe(0);
});

test("the bots' room is set, left by the way it was entered, and stands as it was set on the next visit", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(LANDSCAPE);
  await openApp(page, baseURL!, { flies: true });
  const two = page.getByRole("radio", { name: copy["quickmatch.mode2Label"] });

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

test("a double tap on the front card's button goes into the room and starts nothing", async ({ page, baseURL }) => {
  await page.setViewportSize(LANDSCAPE);
  await openApp(page, baseURL!, { flies: true });
  await front(page, copy["lobby.titleVsBot"]);
  await settled(page, SETTLE_MS);
  // The mouse and not the locator, which would wait for home's own button to be there again.
  const box = (await page.locator(HERO).boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await tapPoint(page, ...at);
  await page.waitForTimeout(100); // fixed wait on purpose: the gap between a double tap's two presses
  await tapPoint(page, ...at);
  await page.waitForURL(/\/lobby\?mode=bot/);
  await settled(page, SETTLE_MS);
  expect(new URL(page.url()).pathname, "the second tap started a match").toBe("/lobby");
});

test("a press the room hears before its own screen is up is not lost: back turns round, start deals", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(LANDSCAPE);
  await openApp(page, baseURL!, { flies: true });
  await front(page, copy["lobby.titleVsBot"]);
  await settled(page, SETTLE_MS);
  /** Presses the first `name` in sight, or the first once the address is the room's. */
  const enterAnd = async (name: string, landed = false) => {
    await page.evaluate(
      ([hero, label, at]) => {
        const press = (el: Element) => (el as HTMLElement).click();
        press(document.querySelector(hero)!);
        const look = () => {
          const key = [...document.querySelectorAll(`[role="button"][aria-label="${label}"], button[aria-label="${label}"]`)].find((el) => el.getClientRects().length > 0);
          if (key && location.pathname.startsWith(at)) press(key);
          else requestAnimationFrame(look);
        };
        look();
      },
      [HERO, name, landed ? "/lobby" : "/"]
    );
  };

  const count = (n: 2 | 3 | 4) => copy[({ 2: "quickmatch.mode2Label", 3: "quickmatch.modeTrioLabel", 4: "quickmatch.mode4FreeLabel" } as const)[n]];
  // Another number each frame until the room's own screen is there: whichever came last was pressed as the one took over from the other.
  const last = await page.evaluate(
    ([hero, ...counts]) =>
      new Promise<string>((done) => {
        (document.querySelector(hero) as HTMLElement).click();
        let pressed = 0;
        const next = () => {
          if (location.pathname.startsWith("/lobby")) return done(counts[(pressed - 1) % counts.length]);
          const key = [...document.querySelectorAll(`[role="radio"][aria-label="${counts[pressed % counts.length]}"]`)].find((el) => el.getClientRects().length > 0);
          if (key) {
            (key as HTMLElement).click();
            pressed++;
          }
          requestAnimationFrame(next);
        };
        next();
      }),
    [HERO, count(2), count(3), count(4)]
  );
  await settled(page, SETTLE_MS);
  await expect(page.getByRole("radio", { name: last }), "a choice was lost").toBeChecked();
  await page.getByRole("radio", { name: count(2) }).click();
  await page.getByRole("button", { name: copy["common.back"] }).click();
  await front(page, copy["lobby.titleVsBot"]);
  await settled(page, SETTLE_MS);
  await page.keyboard.press("ArrowRight");
  await settled(page, SETTLE_MS);
  await page.keyboard.press("ArrowLeft");
  await settled(page, SETTLE_MS);
  await openWay(page, copy["lobby.titleVsBot"]);
  await page.waitForURL(/\/lobby\?mode=bot/);
  await expect(page.getByRole("radio", { name: count(2) }), "forgotten once another card had been in front").toBeChecked();
  await page.getByRole("button", { name: copy["common.back"] }).click();
  await settled(page, SETTLE_MS);

  /** How wide the room ever stood open in its card, in windows, while no screen of its own lay over home. */
  const watchOpening = () =>
    page.evaluate(() => {
      const seen = window as unknown as { widest: number };
      seen.widest = 0;
      const look = () => {
        for (const el of document.querySelectorAll('[data-testid="room-opens"]')) seen.widest = Math.max(seen.widest, el.getBoundingClientRect().width / innerWidth);
        requestAnimationFrame(look);
      };
      look();
    });
  await watchOpening();
  for (const landed of [false, true]) {
    await enterAnd(copy["common.back"], landed);
    await settled(page, SETTLE_MS);
    if (!landed) expect(await page.evaluate(() => (window as unknown as { widest: number }).widest), "the room was opened before the camera turned round").toBeLessThan(0.5);
    await expect(page.locator(HERO)).toBeVisible();
    expect(new URL(page.url()).pathname, "back was lost").toBe("/");
  }

  await enterAnd(copy["lobby.start"]);
  await expect(page.getByTestId("game-table"), "start was lost").toBeVisible({ timeout: 30_000 });
});
