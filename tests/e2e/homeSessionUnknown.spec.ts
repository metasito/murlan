// Home while the server has not yet said who is playing: it neither says "signed out" nor sends
// anyone to sign in, a press waits for the answer, and nothing moves when the answer lands.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openWay, uniqueUsername } from "./helpers/navigation";
import { settled } from "./helpers/settle";
import { it as copy } from "../../locales/it";
import { Motion } from "../../lib/tokens";
import { AUTH_USER_KEY, TUTORIAL_SEEN_KEY } from "../../lib/storageKeys";

const SIZES = [[568, 320], [667, 375], [844, 390], [1440, 900], [390, 844], [320, 568]] as const;
const SETTLE_MS = 3_000;
const ME = "**/api/auth/me";
const byTestId = (id: string) => `[data-testid="${id}"]`;
const STEADY = [...["home-hero", "home-mode-tile", "home-account-settings"].map(byTestId), 'main img[src$="logo.webp"], [role="main"] img[src$="logo.webp"]'];
const ARRIVING = ["home-account-avatar", "home-friends", "home-ranking"].map(byTestId);

type Box = { id: string; x: number; y: number; right: number; bottom: number };

const boxesOf = (page: Page, selectors: readonly string[]): Promise<Box[]> =>
  page.evaluate(
    (selectors) =>
      selectors.flatMap((id) =>
        [...document.querySelectorAll(id)]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0)
          .map((r) => ({ id, x: Math.round(r.x), y: Math.round(r.y), right: Math.round(r.right), bottom: Math.round(r.bottom) }))
      ),
    selectors
  );

/** The home of a cookie with nothing cached, the server's answer held until `answer` is called. */
async function openUnanswered(page: Page, baseURL: string, signedIn: boolean) {
  await page.addInitScript((key) => window.localStorage.setItem(key, "1"), TUTORIAL_SEEN_KEY);
  const username = uniqueUsername("slow");
  if (signedIn) {
    const registered = await page.request.post(`${baseURL}/api/auth/register`, {
      data: { username, email: `${username}@example.test`, password: "e2e-test-pw" },
    });
    expect(registered.status()).toBe(202);
  }
  let answer = () => {};
  const open = async () => {
    const held = new Promise<void>((resolve) => { answer = resolve; });
    await page.unroute(ME);
    await page.route(ME, async (route) => {
      await held;
      await route.continue();
    });
    await page.evaluate((key) => window.localStorage.removeItem(key), AUTH_USER_KEY).catch(() => {});
    await page.goto(baseURL);
    await page.getByTestId("home-hero").waitFor();
    // fixed wait on purpose: how long home stood unanswered is what is under test
    await page.waitForTimeout(2 * Motion.duration.reveal);
  };
  return { username, open, answer: () => answer() };
}

for (const signedIn of [true, false]) {
  test(`${signedIn ? "signed in" : "signed out"}, home claims nothing until the answer, and nothing moves when it lands`, async ({ page, baseURL }) => {
    test.setTimeout(2 * 60_000);
    const home = await openUnanswered(page, baseURL!, signedIn);
    for (const [width, height] of SIZES) {
      const where = `${width}x${height}`;
      await page.setViewportSize({ width, height });
      await home.open();
      await expect(page.getByRole("button", { name: copy["auth.tabLogin"], exact: true }), `${where}: home asks to sign in`).toHaveCount(0);
      for (const lock of [copy["home.playOnlineSignedOut"], copy["home.requiresAccount"]])
        await expect(page.getByRole("button", { name: lock }), `${where}: a way to play is behind an account`).toHaveCount(0);
      const before = await boxesOf(page, STEADY);
      expect(before.length, `${where}: everything measured`).toBeGreaterThanOrEqual(6);

      const front = page.getByTestId("home-hero");
      await expect(front, `${where}: nobody is known, so the bots lead`).toHaveAttribute("aria-label", copy["lobby.titleVsBot"]);

      home.answer();
      const known = signedIn ? page.getByRole("button", { name: `${home.username}, ${copy["profile.title"]}` }) : page.getByRole("button", { name: copy["auth.tabLogin"], exact: true });
      await expect(known).toBeVisible();
      await settled(page, SETTLE_MS);
      await expect(front, `${where}: another card came forward as the answer landed`).toHaveAttribute("aria-label", copy["lobby.titleVsBot"]);
      expect(await boxesOf(page, STEADY), `${where}: home moved when the answer landed`).toEqual(before);

      if (!signedIn) continue;
      const arrived = await boxesOf(page, ARRIVING);
      const beside = await boxesOf(page, STEADY);
      expect(arrived.length, `${where}: the player's own controls arrived`).toBeGreaterThan(0);
      for (const a of arrived) {
        expect(a.x >= 0 && a.y >= 0 && a.right <= width && a.bottom <= height, `${where}: ${JSON.stringify(a)} leaves the window`).toBe(true);
        const under = beside.filter((b) => a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom);
        expect(under, `${where}: ${a.id} at ${JSON.stringify(a)} lies over another control`).toEqual([]);
      }
    }
  });
}

test("a press made before the answer goes where it was asked once the answer lands", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await page.setViewportSize({ width: 844, height: 390 });
  const home = await openUnanswered(page, baseURL!, true);
  await home.open();
  await openWay(page, copy["quickmatch.title"]);
  home.answer();
  await page.getByTestId("quickmatch-modes").waitFor();
  await expect(page).toHaveURL(/\/quickmatch$/);

  await home.open();
  await openWay(page, copy["onlineLobby.title"]);
  home.answer();
  await page.getByRole("button", { name: copy["onlineLobby.createRoom"], exact: true }).waitFor();
});

test("and leads to sign-in, with the way back, when the answer is that nobody is", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  const home = await openUnanswered(page, baseURL!, false);
  await home.open();
  await openWay(page, copy["quickmatch.title"]);
  home.answer();
  await page.waitForURL(/\/auth\?next=.*quickmatch/);
});

test("a player this device remembers gets their own home at once, however slow the server", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 844, height: 390 });
  const home = await openUnanswered(page, baseURL!, true);
  await home.open();
  home.answer();
  const nameplate = page.getByRole("button", { name: `${home.username}, ${copy["profile.title"]}` });
  await nameplate.waitFor();
  await page.waitForFunction((key) => window.localStorage.getItem(key) !== null, AUTH_USER_KEY);

  await page.unroute(ME);
  let answered = () => {};
  const held = new Promise<void>((resolve) => { answered = resolve; });
  await page.route(ME, async (route) => { await held; await route.continue(); });
  await page.reload();
  await nameplate.waitFor();
  const front = page.getByTestId("home-hero");
  await expect(front, "a player it remembers meets somebody else's home").toHaveAttribute("aria-label", copy["quickmatch.title"]);
  // fixed wait on purpose: how long home stood unanswered is what is under test
  await page.waitForTimeout(2 * Motion.duration.reveal);
  await expect(page.getByRole("button", { name: copy["home.customize"] }), "the signed-in home has no Customise").toHaveCount(0);
  const before = await boxesOf(page, STEADY);
  answered();
  await settled(page, SETTLE_MS);
  expect(await boxesOf(page, STEADY)).toEqual(before);
  await expect(front).toHaveAttribute("aria-label", copy["quickmatch.title"]);
});
