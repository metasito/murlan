// tests/e2e/homeArena.spec.ts — the home screen's composition, which is the
// half of #394 no unit test can decide.
//
// `tests/ui-rules/homeMenuModel.test.ts` settles *which* ways to play are offered and
// which are promoted; that is a set, and a set is decidable from source.
// `tests/native/homeHeroSignedOut.test.tsx` holds the signed-out hero's name to
// it. Where they land is not decidable there: `@testing-library/react-native`
// runs on `react-test-renderer`, which never runs flexbox, so "the quiet row is
// against the bottom edge" and "the account block is never one line" are true
// or false only in a browser.
import { atRest } from "./helpers/atRest";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { LOCALE_KEY, OFFLINE_SAVE_KEY } from "../../lib/storageKeys.ts";
import { setDeviceOffline } from "./helpers/deviceNetwork";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { offlineSave, seedSave } from "./helpers/offlineSeed";
// The suite runs the app in Italian. Read from the locale rather than restated
// here: a spec holding its own copy of the copy goes stale on the next rename
// and fails naming a string nobody changed.
import { it as copy } from "../../locales/it";

test.use({ reducedMotion: "reduce" });

const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

const HERO = '[data-testid="home-hero"]';
const TILE = '[data-testid="home-mode-tile"]';
const SETTINGS = '[data-testid="home-account-settings"]';
const FRONT = '[data-testid="home-front-card"]';

/** Opens home with a game already saved, without resuming it. */
async function openWithSave(page: Page, baseURL: string): Promise<void> {
  await seedSave(page, offlineSave({ seats: 4 }));
  await openApp(page, baseURL);
}

const box = (page: Page, selector: string) => page.locator(selector).first().boundingBox();

const labels = (page: Page) => page.locator(TILE).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));

test("a save makes the button Resume on the bots card, with a new match beside it and the other three ways waiting", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize(PORTRAIT);
  await openWithSave(page, baseURL!);

  await expect(page.locator(HERO)).toHaveCount(1);
  await expect(page.locator(HERO)).toHaveAttribute("aria-label", copy["home.resumeGame"]);
  await expect(page.locator(TILE)).toHaveCount(3);
  expect((await labels(page)).filter((l) => l.includes(copy["lobby.titleVsBot"])), "the bots are in front and waiting too").toEqual([]);

  await page.getByRole("button", { name: copy["result.newMatch"] }).click();
  await page.waitForURL(/\/lobby\?mode=bot/);
});

test("the links sit against the bottom edge, not trailing the button", async ({ page, baseURL }) => {
  await page.setViewportSize(PORTRAIT);
  await openApp(page, baseURL!);

  const row = (await box(page, SETTINGS))!;
  const hero = (await box(page, HERO))!;
  expect(row.y, "the links are above the button").toBeGreaterThanOrEqual(hero.y + hero.height);
  expect(PORTRAIT.height - (row.y + row.height), "dead screen under the bottom row").toBeLessThanOrEqual(row.height);
});

test("signed out, the account-only ways are locked, and choosing one turns the button into sign-in", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize(PORTRAIT);
  await openWithSave(page, baseURL!);

  for (const name of [copy["onlineLobby.title"], copy["quickmatch.title"]]) {
    const label = (await labels(page)).find((l) => l.startsWith(name));
    expect(label, `${name} is not offered at all`).toBeTruthy();
    expect(label, `${name} is offered with no reason it is locked`).toContain(copy["home.requiresAccount"]);
  }

  await page.getByRole("button", { name: copy["onlineLobby.title"] }).click();
  await expect(page.locator(HERO)).toHaveText(copy["home.playOnlineSignedOut"]);
  await page.locator(HERO).click();
  await expect(page, "a locked way did not lead to sign-in").toHaveURL(/\/auth/);
  await expect(page.getByText(copy["home.lockedFriends"])).toBeVisible();
});

test("landscape keeps the player and Friends left of the cards, Ranking and Settings right, on one line and clear of them", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize(PORTRAIT);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("arena"));
  await page.setViewportSize(LANDSCAPE);

  // `:visible`, because the screen left behind by /auth stays mounted at 0x0
  // and would otherwise match too — the same stale-node problem the icon-glyph
  // sweep solves with its own displayed filter.
  const row: Record<string, { x: number; y: number; width: number; height: number }> = {};
  for (const id of ["home-account-avatar", "home-friends", "home-ranking", "home-account-settings"]) {
    const link = page.locator(`[data-testid="${id}"]:visible`);
    await link.waitFor();
    row[id] = (await link.boundingBox())!;
  }
  const order = Object.values(row);
  order.slice(1).forEach((link, i) => expect(link.x, "two links overlap").toBeGreaterThan(order[i].x + order[i].width));
  const middles = order.map((link) => link.y + link.height / 2);
  expect(Math.max(...middles) - Math.min(...middles), "the links are not on one line").toBeLessThanOrEqual(1);

  const front = (await box(page, `${FRONT}:visible`))!;
  const middle = front.x + front.width / 2;
  expect(row["home-friends"].x + row["home-friends"].width, "Friends stands on the left").toBeLessThan(middle);
  expect(row["home-ranking"].x, "Ranking stands on the right").toBeGreaterThan(middle);
  for (const [id, link] of Object.entries(row)) {
    const beside = link.x >= front.x + front.width || link.x + link.width <= front.x;
    const words = (await page.locator(`[data-testid="${id}"]:visible div`).last().boundingBox())!;
    expect(beside || words.y >= front.y + front.height, `${id} runs under the front card`).toBe(true);
  }
});

/** How much of the floating offline pill shows, through every ancestor's opacity. */
const pillShown = (page: Page) =>
  page.evaluate(() => {
    const pill = document.querySelector('[data-testid="notice-offline"]');
    let o = pill ? 1 : 0;
    for (let n: Element | null = pill; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
    return o;
  });

test("offline, the bots lead, Online is disabled with its reason, and home says so above the button", async ({
  page,
  context,
  baseURL,
}) => {
  for (const viewport of [PORTRAIT, LANDSCAPE]) {
    await page.setViewportSize(viewport);
    await openApp(page, baseURL!);
    await setDeviceOffline(context, page, true);

    await expect(page.locator(HERO)).toHaveAttribute("aria-label", new RegExp(copy["lobby.titleVsBot"]));
    const online = page.getByRole("button", { name: copy["quickmatch.title"] });
    await expect(online).toHaveAttribute("aria-disabled", "true");
    await expect(online).toHaveAttribute("aria-label", new RegExp(copy["offlineBanner.text"]));

    const banner = page.locator('[data-testid="home-offline-banner"]');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(copy["offlineBanner.homeBody"]);
    await expect.poll(() => pillShown(page), `${viewport.width}px: the floating pill still shows on home`).toBe(0);

    await atRest(page, HERO);
    const b = (await banner.boundingBox())!;
    const hero = (await box(page, HERO))!;
    const logo = (await page.locator('[data-testid="home-brand"] img').first().boundingBox())!;
    const front = (await box(page, FRONT))!;
    expect(b.y, `${viewport.width}px: the notice is not below the logo`).toBeGreaterThanOrEqual(logo.y + logo.height);
    expect(b.y + b.height, `${viewport.width}px: the notice runs into the button`).toBeLessThanOrEqual(hero.y + 1);
    const beside = b.x + b.width <= front.x + 1 || b.y >= front.y + front.height;
    expect(beside, `${viewport.width}px: the notice lies over the front card`).toBe(true);

    await setDeviceOffline(context, page, false);
    await expect(banner).toHaveCount(0);
  }
});

test("offline, every screen opened from home says so in its title row", async ({ page, context, baseURL }) => {
  await page.setViewportSize(PORTRAIT);
  await openApp(page, baseURL!);
  await setDeviceOffline(context, page, true);
  await expect(page.locator('[data-testid="home-offline-banner"]')).toBeVisible();
  await page.getByTestId("home-rules").click();
  await page.waitForURL(/\/rules/);
  await expect(page.locator('[data-testid="offline-line"]:visible'), "a page with a track says it in its title row").toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: copy["auth.submitLogin"], exact: true }).first().click();
  await page.waitForURL(/\/auth/);
  await page.getByRole("button", { name: copy["auth.forgotPassword"] }).click();
  await page.waitForURL(/\/recover/);
  await expect(page.locator('[data-testid="offline-line"]:visible'), "and so does a screen opened from that one").toBeVisible();
  await setDeviceOffline(context, page, false);
});

test("a discarded-save banner does not cover the hero in landscape", async ({ page, baseURL }) => {
  await page.setViewportSize(LANDSCAPE);
  await page.addInitScript(
    (key) => window.localStorage.setItem(key, JSON.stringify({ version: 1 })),
    OFFLINE_SAVE_KEY
  );
  await openApp(page, baseURL!);

  const banner = page.locator('[data-testid="notification-banner"]');
  await expect(banner).toContainText(copy["offlineGame.saveDiscardedTitle"]);
  await expect
    .poll(async () => {
      const b = (await box(page, '[data-testid="notification-banner"]'))!;
      const hero = (await box(page, HERO))!;
      return b.y < 0 ? -Infinity : hero.y - (b.y + b.height);
    }, { message: "the banner covers Gioca online" })
    .toBeGreaterThanOrEqual(-1);
});

const WIDE = { width: 1440, height: 900 };

test("on a wide window home and the bots lobby keep a centred body", async ({ page, baseURL }) => {
  await page.setViewportSize(WIDE);
  await openApp(page, baseURL!);
  const span = async (left: Locator, right: Locator) => {
    const a = (await left.boundingBox())!;
    const b = (await right.boundingBox())!;
    // In the menu's own points: a wide browser window draws them larger (`windowZoom`).
    const zoom = b.width / (await right.evaluate((el) => (el as HTMLElement).offsetWidth));
    return { width: (b.x + b.width - a.x) / zoom, offCentre: Math.abs((a.x + b.x + b.width) / 2 - WIDE.width / 2) };
  };
  await atRest(page, HERO);
  const home = await span(page.locator(HERO), page.locator(TILE).last());
  await page.goto(`${baseURL}/lobby?mode=bot`);
  const lobby = await span(page.getByRole("radiogroup").first(), page.getByRole("button", { name: copy["lobby.start"], exact: true }));
  for (const [name, body] of Object.entries({ home, lobby })) expect(body.offCentre, `${name}'s body is centred`).toBeLessThanOrEqual(1);
});

test("no card cuts its name and no word on home is cut in Albanian or English, on the narrowest phones each way up", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  const cut: string[] = [];
  for (const { saved, locale, ...viewport } of [
    { width: 320, height: 568, saved: false, locale: "sq" },
    { width: 667, height: 375, saved: true, locale: "sq" },
    { width: 568, height: 320, saved: true, locale: "sq" },
    { width: 320, height: 568, saved: true, locale: "sq" },
    { width: 568, height: 320, saved: false, locale: "en" },
  ]) {
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
    await page.setViewportSize(viewport);
    await (saved ? openWithSave : openApp)(page, baseURL!);
    await expect(page.locator(TILE)).toHaveCount(3);
    const found = await page.locator('[role="main"]').evaluate((home) =>
      [...home.querySelectorAll<HTMLElement>("*")]
        .filter((el) => el.childElementCount === 0 && el.textContent && el.clientWidth > 0)
        .filter((el) => {
          const words = document.createRange();
          words.selectNodeContents(el);
          const tall = parseFloat(getComputedStyle(el).lineHeight) / 2;
          const tops = [...words.getClientRects()].map((r) => r.top).sort((a, b) => a - b);
          const lines = 1 + tops.slice(1).filter((top, i) => top - tops[i] > tall * 0.6).length;
          const clamp = getComputedStyle(el).webkitLineClamp;
          const cutShort = clamp !== "none" && el.scrollHeight > el.clientHeight + 1;
          const broken = !!el.closest('[data-testid="home-play"]') && lines > el.textContent!.split("\n").length;
          return cutShort || broken || el.scrollWidth > el.clientWidth + 1;
        })
        .map((el) => el.textContent)
    );
    cut.push(...found.map((label) => `${locale} ${viewport.width}x${viewport.height}: ${label}`));
  }
  expect(cut).toEqual([]);
});
