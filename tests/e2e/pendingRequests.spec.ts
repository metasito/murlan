// What waits for an answer on the friends screen, in the browser's own tree.
//
// No unit test can stand in for this one: whether what waits is on the screen is exactly the thing a
// `react-test-renderer` snapshot will happily agree with while the real one shows nothing.

import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ago, button, laidOut, SETTLE_CEILING_MS } from "./helpers/menuPlaces";
import { LYING } from "./helpers/menuWindows";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { settled } from "./helpers/settle";
import { it as copy } from "../../locales/it";

const FRIENDS_BUTTON = /^Amici/;

async function openFriends(page: Page): Promise<void> {
  await page.getByRole("button", { name: FRIENDS_BUTTON }).first().click();
  await page.waitForURL(/\/friends/);
  await expect(page.getByRole("heading", { name: copy["friends.title"], exact: true })).toBeVisible();
}

/** Searches for `username` and sends them a request, from the friends screen. */
async function sendRequestTo(page: Page, username: string): Promise<void> {
  await page.getByRole("textbox", { name: copy["friends.searchByUsername"] }).fill(username);
  await page.getByRole("button", { name: copy["friends.searchButtonA11yLabel"] }).click();
  const send = page.getByRole("button", {
    name: copy["friends.sendRequestA11yLabel"].replace("{{username}}", username),
  });
  await send.click();
  await expect(send).toBeHidden();
}

test("pending requests — an empty page says how to fill it, and each direction stands with its own key", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(3 * 60_000);

  const contextA = await browser.newContext({ locale: "it-IT" });
  const contextB = await browser.newContext({ locale: "it-IT" });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  try {
    const userA = uniqueUsername("e2ependa");
    const userB = uniqueUsername("e2ependb");

    await openApp(pageA, baseURL!);
    await registerNewAccount(pageA, userA);
    await openApp(pageB, baseURL!);
    await registerNewAccount(pageB, userB);

    // 1. A brand-new account has nobody at all: the page says so, and the field
    //    that changes it is open.
    await openFriends(pageA);
    const emptyLine = copy["friends.emptyFriendsTitle"];
    await expect(pageA.getByText(emptyLine)).toBeVisible();
    await expect(pageA.getByTestId("incoming-request")).toHaveCount(0);
    const cancelOf = (page: Page, username: string) => page.getByRole("button", { name: copy["friends.cancelRequestA11yLabel"].replace("{{username}}", username) });

    // 2. A sends to B. B stands on A's page with the key that takes it back, and
    //    says how long it has been waiting rather than only that it is.
    await sendRequestTo(pageA, userB);
    await expect(cancelOf(pageA, userB)).toBeVisible();
    await expect(pageA.getByText(userB, { exact: true })).toBeVisible();
    await expect(
      pageA.getByText(copy["friends.awaitingSince"].replace("{{time}}", copy["friends.timeJustNow"]))
    ).toBeVisible();
    await expect(pageA.getByText(emptyLine)).toBeHidden();
    await expect(pageA.getByTestId("incoming-request")).toHaveCount(0);

    // 3. The same request, from the other side: incoming, and actionable.
    await openFriends(pageB);
    await expect(pageB.getByTestId("incoming-request")).toHaveCount(1);
    await expect(cancelOf(pageB, userA)).toHaveCount(0);
    const accept = pageB.getByRole("button", {
      name: copy["friends.acceptRequestA11yLabel"].replace("{{username}}", userA),
    });
    await expect(accept).toBeVisible();

    // The request names what each control does, keeps both at the touch
    // minimum, says how old it is, and has no menu of its own.
    const decline = pageB.getByRole("button", {
      name: copy["friends.declineRequestA11yLabel"].replace("{{username}}", userA),
    });
    await expect(accept).toHaveText(copy["friends.accept"]);
    for (const control of [accept, decline]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    const incoming = pageB.getByTestId("incoming-request");
    await expect(incoming.getByTestId("player-menu")).toHaveCount(0);
    await expect(
      incoming.getByText(copy["friends.requestAge"].replace("{{time}}", copy["friends.timeJustNow"]))
    ).toBeVisible();

    // 4. Accepting takes what waited away and leaves the friend.
    await accept.click();
    await expect(incoming).toHaveCount(0);
    await expect(pageB.getByRole("button", { name: new RegExp(`^${userA}, `) })).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("pending requests — the home badge counts only what needs you", async ({ browser, baseURL }) => {
  test.setTimeout(3 * 60_000);

  const contextA = await browser.newContext({ locale: "it-IT" });
  const contextB = await browser.newContext({ locale: "it-IT" });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  try {
    const userA = uniqueUsername("e2ebadga");
    const userB = uniqueUsername("e2ebadgb");

    await openApp(pageA, baseURL!);
    await registerNewAccount(pageA, userA);
    await openApp(pageB, baseURL!);
    await registerNewAccount(pageB, userB);

    await openFriends(pageA);
    await sendRequestTo(pageA, userB);

    // A holds one outgoing request and owes nobody anything, so the home button
    // stays unnumbered.
    await expect(pageA.getByRole("button", { name: copy["friends.cancelRequestA11yLabel"].replace("{{username}}", userB) })).toBeVisible();
    await pageA.getByRole("button", { name: copy["common.back"] }).click();
    await expect(
      pageA.getByRole("button", { name: copy["home.friendsLabel"], exact: true }).first()
    ).toBeVisible();

    // B holds the matching incoming request, which does count — on the home
    // button's own name, which is where a task counter belongs.
    await pageB.reload();
    await expect(
      pageB.getByRole("button", {
        name: copy["home.friendsA11yLabel_one"].replace("{{count}}", "1"),
      }).first()
    ).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("friends screen — with nobody there yet, the field that finds somebody is open above everything else", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(2 * 60_000);

  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("e2eorder"));
  await openFriends(page);

  const field = page.getByRole("textbox", { name: copy["friends.searchByUsername"] });
  await expect(field).toBeVisible();
  const [asked, empty] = [(await field.boundingBox())!, (await page.getByText(copy["friends.emptyFriendsTitle"]).boundingBox())!];
  expect(asked.y + asked.height).toBeLessThan(empty.y);
});

test("friends screen — an empty page keeps its words together on a tall window", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await page.setViewportSize({ width: 390, height: 1600 });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("e2etall"));
  await openFriends(page);

  const lastCard = (await page.getByText(copy["friends.emptyFriendsTitle"]).boundingBox())!;
  expect(lastCard.y + lastCard.height).toBeLessThan(1100);
});

/** The figures lying down: every one that is in the window is there whole, and its words with it, which may reach into the room between two figures and never to the next one's. */
const cutFigures = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="friend-figure"]')].flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (r.right <= 1 || r.left >= innerWidth - 1 || r.bottom <= 1 || r.top >= innerHeight - 1) return [];
      const name = el.textContent!.slice(0, 24);
      const boxes = [{ left: 0, top: 0, right: innerWidth, bottom: innerHeight }];
      for (let p = el.parentElement; p; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") boxes.push(p.getBoundingClientRect());
      if (boxes.some((b) => r.right <= b.left + 1 || r.left >= b.right - 1)) return [];
      const cut = boxes.some((b) => r.left < b.left - 1 || r.right > b.right + 1);
      const words = [...el.querySelectorAll("div")].filter((d) => d.childElementCount === 0 && d.textContent && (d.scrollWidth > d.clientWidth + 1 || d.scrollHeight > d.clientHeight + 1));
      const lines = (of: Element) => [...of.querySelectorAll("div")].filter((d) => d.childElementCount === 0 && d.textContent);
      const others = [...document.querySelectorAll('[data-testid="friend-figure"]')].filter((other) => other !== el).flatMap(lines).map((d) => d.getBoundingClientRect());
      const wide = lines(el).filter((d) => {
        const w = d.getBoundingClientRect();
        return boxes.some((b) => w.left < b.left - 1 || w.right > b.right + 1) || others.some((o) => w.left < o.right + 1 && w.right > o.left - 1 && w.top < o.bottom && w.bottom > o.top);
      });
      return [...(cut ? [`${name}: cut by the edge`] : []), ...[...words, ...wide].map((d) => `${name}: "${d.textContent}" has no room beside the next`)];
    })
  );

test("friends lying down stand whole, however many there are, and the way to the rest is a key", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("many"));
  const told: string[] = [];
  for (const many of [5, 7, 13]) {
    await page.unrouteAll();
    await page.route(/\/api\/friends/, (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = path.endsWith("/sent")
        ? [{ id: "q2", userId: "u8", username: "Teuta", createdAt: new Date(Date.now() - 3 * 60_000).toISOString() }]
        : path.endsWith("/friends") ? Array.from({ length: many - 1 }, (_, i) => ({ id: `f${i}`, username: `Amico ${i}`, lastSeen: ago(i * 5) })) : [];
      return route.fulfill({ json });
    });
    await page.goto("/friends");
    await page.getByTestId("friend-figure").first().waitFor();
    await settled(page, SETTLE_CEILING_MS);
    for (const size of LYING) {
      await page.setViewportSize(size);
      await laidOut(page);
      const on = button(page, copy["friends.pageOnA11yLabel"]);
      for (let turn = 0; turn < many; turn++) {
        for (const fault of await cutFigures(page)) told.push(`${many} at ${size.width}x${size.height}, page ${turn + 1}: ${fault}`);
        if ((await on.count()) === 0 || !(await on.isEnabled())) break;
        await on.click();
        await laidOut(page);
      }
      const last = page.getByTestId("friend-figure").filter({ hasText: "Teuta" });
      if (!(await last.isVisible())) told.push(`${many} at ${size.width}x${size.height}: the last one cannot be come to`);
    }
  }
  expect(told).toEqual([]);
});
