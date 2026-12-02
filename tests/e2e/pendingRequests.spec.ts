// The PENDING section on the friends screen, in the browser's own tree.
//
// No unit test can stand in for this one: whether a section renders when its
// lists are empty is exactly the thing a `react-test-renderer` snapshot will
// happily agree with while the real screen shows nothing.

import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { it as copy } from "../../locales/it";

const FRIENDS_BUTTON = /^Amici/;

async function openFriends(page: Page): Promise<void> {
  await page.getByRole("button", { name: FRIENDS_BUTTON }).first().click();
  await page.waitForURL(/\/friends/);
  await expect(page.getByRole("heading", { name: copy["friends.sectionPending"] })).toBeVisible();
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

test("pending requests — the section is there when empty, and names both directions when not", async ({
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

    // 1. A brand-new account has nothing pending in either direction, and the
    //    section still says so rather than rendering nothing at all.
    await openFriends(pageA);
    const emptyLine = copy["friends.emptyPendingTitle"];
    await expect(pageA.getByText(emptyLine)).toBeVisible();
    await expect(pageA.getByText(copy["friends.pendingIncoming"])).toBeHidden();
    await expect(pageA.getByText(copy["friends.pendingOutgoing"])).toBeHidden();

    // 2. A sends to B. A's own copy moves under "waiting for them", and says
    //    how long it has been waiting rather than only that it is.
    await sendRequestTo(pageA, userB);
    await expect(pageA.getByText(copy["friends.pendingOutgoing"])).toBeVisible();
    await expect(pageA.getByText(userB, { exact: true })).toBeVisible();
    await expect(
      pageA.getByText(copy["friends.awaitingSince"].replace("{{time}}", copy["friends.timeJustNow"]))
    ).toBeVisible();
    await expect(pageA.getByText(emptyLine)).toBeHidden();
    await expect(pageA.getByText(copy["friends.pendingIncoming"])).toBeHidden();

    // 3. The same request, from the other side: incoming, and actionable.
    await openFriends(pageB);
    await expect(pageB.getByText(copy["friends.pendingIncoming"])).toBeVisible();
    await expect(pageB.getByText(copy["friends.pendingOutgoing"])).toBeHidden();
    await expect(pageB.getByTestId("section-count")).toHaveText("1");
    const accept = pageB.getByRole("button", {
      name: copy["friends.acceptRequestA11yLabel"].replace("{{username}}", userA),
    });
    await expect(accept).toBeVisible();

    // The request row names what each control does, keeps both at the touch
    // minimum, says how old the request is, and has no ••• beside them.
    const decline = pageB.getByRole("button", {
      name: copy["friends.declineRequestA11yLabel"].replace("{{username}}", userA),
    });
    await expect(accept).toHaveText(copy["friends.accept"]);
    await expect(decline).toHaveText(copy["friends.decline"]);
    for (const control of [accept, decline]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    const incoming = pageB.getByTestId("incoming-request");
    await expect(incoming.getByTestId("player-menu")).toHaveCount(0);
    await expect(
      incoming.getByText(copy["friends.requestAge"].replace("{{time}}", copy["friends.timeJustNow"]))
    ).toBeVisible();

    // 4. Accepting empties both directions, and the section survives it.
    await accept.click();
    await expect(pageB.getByText(emptyLine)).toBeVisible();
    await expect(pageB.getByText(userA, { exact: true })).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test("pending requests — the section counts both ways, the home badge counts only what needs you", async ({ browser, baseURL }) => {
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

    // A holds one outgoing request. The section is called PENDING and has one
    // row in it, so it says 1 — an inventory count, like the friends count.
    // A has no friends, so PENDING's is the only badge on the screen.
    await expect(pageA.getByText(copy["friends.pendingOutgoing"])).toBeVisible();
    await expect(pageA.getByTestId("section-count")).toHaveText("1");

    // The home button is the other kind of number. A owes nobody anything, so
    // it stays unnumbered.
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

test("friends screen — Add Friend is the first section, above the lists", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(2 * 60_000);

  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("e2eorder"));
  await openFriends(page);

  // The screen title heads the page; a fresh account has no friends and nothing
  // pending, so the only other headings are the sections — group labels appear with rows.
  const headings = await page.getByRole("heading").allTextContents();
  expect(headings.map((h) => h.trim())).toEqual([
    copy["friends.title"],
    copy["friends.sectionAddFriend"],
    copy["friends.sectionFriends"],
    copy["friends.sectionPending"],
  ]);
});

test("friends screen — the list cards size to their content on a tall window", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await page.setViewportSize({ width: 390, height: 1600 });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("e2etall"));
  await openFriends(page);

  const lastCard = (await page.getByText(copy["friends.emptyPendingTitle"]).boundingBox())!;
  expect(lastCard.y + lastCard.height).toBeLessThan(1100);
});
