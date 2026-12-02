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
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { OFFLINE_SAVE_KEY } from "../../lib/storageKeys.ts";
import { setDeviceOffline } from "./helpers/deviceNetwork";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { offlineSave, seedSave } from "./helpers/offlineSeed";
// The suite runs the app in Italian. Read from the locale rather than restated
// here: a spec holding its own copy of the copy goes stale on the next rename
// and fails naming a string nobody changed.
import { it as copy } from "../../locales/it";

const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

const HERO = '[data-testid="home-hero"]';
const TILE = '[data-testid="home-mode-tile"]';
const HOW_TO_PLAY = '[data-testid="home-how-to-play"]';

/** Opens home with a game already saved, without resuming it. */
async function openWithSave(page: Page, baseURL: string): Promise<void> {
  await seedSave(page, offlineSave({ seats: 4 }));
  await openApp(page, baseURL);
}

const box = (page: Page, selector: string) => page.locator(selector).first().boundingBox();

test("a save promotes Resume, and Online drops out of the grid it now leads", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize(PORTRAIT);
  await openWithSave(page, baseURL!);

  await expect(page.locator(HERO)).toHaveCount(1);
  expect(await page.locator(HERO).getAttribute("aria-label")).toContain(copy["home.resumeGame"]);

  // Four with a save, three without — and never the hero twice.
  await expect(page.locator(TILE), "the grid does not hold the four ways to play").toHaveCount(4);
  const tiles = await page.locator(TILE).evaluateAll((els) =>
    els.map((el) => el.getAttribute("aria-label") ?? "")
  );
  expect(
    tiles.filter((l) => l.includes(copy["home.resumeGame"])),
    "Resume is both hero and tile"
  ).toHaveLength(0);
});

test("How to play sits against the bottom edge, not trailing the tiles", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize(PORTRAIT);
  await openApp(page, baseURL!);

  const row = await box(page, HOW_TO_PLAY);
  const lastTile = await page.locator(TILE).last().boundingBox();
  expect(row && lastTile).toBeTruthy();

  expect(row!.y, "How to play is above the tiles").toBeGreaterThan(lastTile!.y);

  // Trailing the tiles means it starts where they end. Pinned means the space
  // is above it, not below — so the gap under it is a padding, and the gap
  // over it is whatever is left of the screen.
  const below = PORTRAIT.height - (row!.y + row!.height);
  const above = row!.y - (lastTile!.y + lastTile!.height);
  expect(below, `${below}px of dead screen under the bottom row`).toBeLessThan(above);
});

test("signed out, the account-only tiles are locked but lead to sign-in", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize(PORTRAIT);
  // With a save the hero is Resume, so both account-only ways of playing sit
  // in the grid. Without one, Online is the hero and is tested there.
  await openWithSave(page, baseURL!);

  const labels = await page.locator(TILE).evaluateAll((els) =>
    els.map((el) => el.getAttribute("aria-label") ?? "")
  );
  for (const name of [copy["onlineLobby.title"], copy["quickmatch.title"]]) {
    const label = labels.find((l) => l.startsWith(name));
    expect(label, `${name} is not offered at all`).toBeTruthy();
    expect(label, `${name} is offered with no reason it is locked`).toContain(
      copy["home.requiresAccount"]
    );
  }

  const tops = await page.locator(TILE).evaluateAll((els) => {
    const byTop = new Map<number, number[]>();
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const top = Math.round(r.top);
      byTop.set(top, [...(byTop.get(top) ?? []), Math.round(r.height)]);
    }
    return [...byTop.values()];
  });
  for (const row of tops) {
    expect(new Set(row).size, `tiles sharing a row drawn at different heights: ${row}`).toBe(1);
  }

  // The icon discs of one row start at one height whatever the label wraps to.
  const discTops = await page.locator(TILE).evaluateAll((els) =>
    els.map((el) => {
      const disc = [...el.querySelectorAll<HTMLElement>("*")].find((d) => {
        const r = d.getBoundingClientRect();
        return Math.round(r.width) === 48 && Math.round(r.height) === 48;
      });
      return disc ? Math.round(disc.getBoundingClientRect().top - el.getBoundingClientRect().top) : -1;
    })
  );
  expect(discTops, "every tile has its 48pt icon disc").not.toContain(-1);
  expect(new Set(discTops).size, `icon offsets differ across tiles: ${discTops}`).toBe(1);

  await page.locator(TILE).nth(1).click();
  await expect(page, "a locked tile did not lead to sign-in").toHaveURL(/\/auth/);
  await expect(page.getByText(copy["home.lockedFriends"])).toBeVisible();
});

test("landscape composes the account block down the column, never along one line", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  // Signed out the block collapses to Sign in and Settings, so there is no
  // pair and no avatar to place. An account is what this composition is *for*,
  // and a spec that skipped itself when signed out never checked it at all.
  await page.setViewportSize(PORTRAIT);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("arena"));
  await page.setViewportSize(LANDSCAPE);

  // `:visible`, because the screen left behind by /auth stays mounted at 0x0
  // and would otherwise match too — the same stale-node problem the icon-glyph
  // sweep solves with its own displayed filter.
  const pair = page.locator('[data-testid="home-account-pair"]:visible');
  await pair.waitFor({ state: "visible" });

  const avatar = (await box(page, '[data-testid="home-account-avatar"]:visible'))!;
  const settings = (await box(page, '[data-testid="home-account-settings"]:visible'))!;
  const pills = await pair.locator('[role="button"]').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left };
    })
  );

  expect(pills.length, "Friends and Ranking are not a pair").toBe(2);
  expect(pills[0].top, "the pair is stacked rather than sharing a line").toBeCloseTo(pills[1].top, 0);
  expect(pills[0].left, "the pair overlaps itself").not.toBeCloseTo(pills[1].left, 0);

  expect(avatar.y + avatar.height, "the avatar is not above the pair").toBeLessThanOrEqual(
    pills[0].top + 1
  );
  expect(settings.y, "Settings shares the pair's line").toBeGreaterThan(pills[0].top);
});

// The owner asked for these to survive the rebuild by name. A regression here
// is silent: the screen still works, and the thing that made it feel like
// something is gone.
test("the floating cards survive the rebuild, in both orientations", async ({ page, baseURL }) => {
  await page.setViewportSize(PORTRAIT);
  await openApp(page, baseURL!);
  await expect(page.locator('[data-testid="floating-card"]')).toHaveCount(6);

  await page.setViewportSize(LANDSCAPE);
  await expect(page.locator('[data-testid="floating-card"]')).toHaveCount(4);
});

test("offline, the bots tile leads, Online is disabled with its reason, and the pill sits in the layout", async ({
  page,
  context,
  baseURL,
}) => {
  for (const viewport of [PORTRAIT, LANDSCAPE]) {
    await page.setViewportSize(viewport);
    await openApp(page, baseURL!);
    await setDeviceOffline(context, page, true);

    await expect(page.locator(HERO)).toHaveAttribute("aria-label", new RegExp(copy["lobby.titleVsBot"]));
    const online = page.locator(TILE).filter({ hasText: copy["quickmatch.title"] });
    await expect(online).toHaveAttribute("aria-disabled", "true");
    await expect(online).toContainText(copy["offlineBanner.text"]);

    const pill = (await box(page, '[data-testid="offline-banner-text"]'))!;
    const hero = (await box(page, HERO))!;
    expect(pill.y + pill.height, `${viewport.width}px: the offline pill overlaps the hero`).toBeLessThanOrEqual(hero.y);
    await expect(page.locator('[data-testid="home-offline-pill"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="offline-banner-text"]'), "the pill is drawn twice").toHaveCount(1);

    await setDeviceOffline(context, page, false);
  }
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
