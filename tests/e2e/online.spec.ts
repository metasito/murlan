// Plays real online games through the server-authoritative socket flow:
// register, create/join a room, and drive the same rendered <GameTable> the
// offline suite drives — the same bot works unmodified because both
// screens share one component and the same accessibility contract.

import type { Page } from "@playwright/test";
import { it } from "../../locales/it.ts";
import { test, expect, isExpectedNoise } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, fillWithBotsAndStart, goToOnlineLobby, joinRoom, startRoom, codeField } from "./helpers/online";
import { driveGameToCompletion, driveSeats } from "./helpers/bot";

const LEAVE_BUTTON = { role: "button" as const, name: "Lascia la partita" };
const nextRoundVote = (page: Page) => page.getByRole("button", { name: it["roundOverOverlay.nextRoundA11yLabel"], exact: true });
const waitingVote = (page: Page) => page.getByRole("button", { name: /^In attesa degli altri/ });

async function isRoundOver(page: Page): Promise<boolean> {
  return nextRoundVote(page).isVisible();
}

/** The round ended on the table: no results overlay, and the vote at the pill's foot deals the next one. */
async function voteForTheNextDeal(pages: Page[]) {
  for (const page of pages) await expect(page.getByRole(LEAVE_BUTTON.role, { name: LEAVE_BUTTON.name })).toHaveCount(0);
  for (const page of pages) await nextRoundVote(page).click();
  for (const page of pages) {
    await expect(nextRoundVote(page)).toHaveCount(0);
    await expect(waitingVote(page)).toHaveCount(0);
  }
}

test("online — host fills the room with bots and plays a real server-authoritative game", async ({
  page,
  baseURL,
  consoleErrors,
}) => {
  test.setTimeout(6 * 60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("e2ehost"));
  await goToOnlineLobby(page);
  await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
  await fillWithBotsAndStart(page);

  await driveGameToCompletion(page, {
    isFinished: isRoundOver,
    log: (line) => test.info().annotations.push({ type: "move", description: line }),
  });
  await voteForTheNextDeal([page]);

  expect(consoleErrors.entries, "no console errors/warnings during the online game").toEqual([]);
});

test("online — two real browsers play a live 2-player game against each other", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(7 * 60_000);

  const contextA = await browser.newContext({ locale: "it-IT" });
  const contextB = await browser.newContext({ locale: "it-IT" });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  await pageA.emulateMedia({ reducedMotion: "reduce" });
  await pageB.emulateMedia({ reducedMotion: "reduce" });

  const errorsA: string[] = [];
  const errorsB: string[] = [];
  for (const [p, sink] of [[pageA, errorsA], [pageB, errorsB]] as const) {
    p.on("console", (msg) => {
      if (msg.type() !== "error" && msg.type() !== "warning") return;
      if (isExpectedNoise(msg.text(), msg.location().url)) return;
      sink.push(`console.${msg.type()}: ${msg.text()}`);
    });
    p.on("pageerror", (err) => sink.push(`pageerror: ${err.message}`));
  }

  try {
    await openApp(pageA, baseURL!);
    await registerNewAccount(pageA, uniqueUsername("e2ea"));
    await openApp(pageB, baseURL!);
    await registerNewAccount(pageB, uniqueUsername("e2eb"));

    await goToOnlineLobby(pageA);
    const code = await createRoom(pageA, { playerCount: 2, gameMode: "free_for_all" });

    await goToOnlineLobby(pageB);
    await joinRoom(pageB, code);

    await startRoom(pageA);
    await pageB.waitForURL(/\/game/);

    await driveSeats([pageA, pageB], {
      isFinished: isRoundOver,
      log: (seat, line) => test.info().annotations.push({ type: `move-${"AB"[seat]}`, description: line }),
    });
    await voteForTheNextDeal([pageA, pageB]);

    expect(errorsA, "no console errors/warnings for player A").toEqual([]);
    expect(errorsB, "no console errors/warnings for player B").toEqual([]);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

// Watch navigates on the server's answer, never on the emit. An unknown code is
// refused, so no state ever arrives, and a game screen with nothing to draw is
// a blank page with no text and no control whose only exit is the browser's
// back button.
test("online — watching a room that does not exist keeps the player in the lobby", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(2 * 60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("e2ewatch"));
  await goToOnlineLobby(page);

  await codeField(page).fill("ZZZZZZ");
  await page.getByRole("button", { name: "Guarda" }).click();

  // Announced, not just drawn — and by text, because NotificationBanner and
  // OfflineBanner are always mounted and both carry role="alert".
  await expect(
    page.getByRole("alert").filter({ hasText: it["server.ROOM_NOT_FOUND"] })
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Crea stanza" })).toBeVisible();
  expect(page.url()).not.toMatch(/\/game/);
});

// Only a real browser can say whether the invite sheet's <Modal> carries the three things a Modal
// is here for: a name, focus kept inside it, and Escape (#474).
test("online — the invite sheet is a modal dialog with a name, and Escape closes it", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(2 * 60_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("e2ejoin"));
  await goToOnlineLobby(page);
  await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });

  await page.getByRole("button", { name: it["room.invite"], exact: true }).click();
  const sheet = page.getByRole("dialog", { name: it["room.inviteFriendsTitle"] });
  await expect(sheet).toBeVisible();
  // What tells assistive technology to ignore everything outside the dialog.
  await expect(sheet).toHaveAttribute("aria-modal", "true");

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/room/);
});

// React Navigation hears the browser's back only after the URL has moved, so a
// guard that merely blocks the removal leaves the room on screen under the
// lobby's URL, and the next back pops the room with the seat still held. No
// unit test runs useLinking's popstate path.
test("browser back on the waiting room asks, and Cancel keeps the room, its URL and the seat", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const LEAVE_TITLE = "Lasciare la stanza?";
  const seatedTwo = async (page: Page) => {
    await expect(page.getByTestId("room-seat-1")).toBeVisible();
    await expect(page.getByTestId("room-seat-1").getByRole("group", { name: it["room.waitingSeat"] })).toHaveCount(0);
  };
  const hostContext = await browser.newContext({ locale: "it-IT" });
  const guestContext = await browser.newContext({ locale: "it-IT" });
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  try {
    await openApp(host, baseURL!);
    await registerNewAccount(host, uniqueUsername("e2ebackh"));
    await goToOnlineLobby(host);
    const code = await createRoom(host, { playerCount: 2, gameMode: "free_for_all" });

    await openApp(guest, baseURL!);
    await registerNewAccount(guest, uniqueUsername("e2ebackg"));
    await goToOnlineLobby(guest);
    await joinRoom(guest, code);
    await seatedTwo(guest);

    const roomUrl = host.url();
    for (let attempt = 0; attempt < 2; attempt++) {
      await host.goBack();
      await expect(host.getByText(LEAVE_TITLE, { exact: true })).toBeVisible();
      await host.getByRole("button", { name: "Annulla", exact: true }).click();
      await expect(host.getByText(LEAVE_TITLE, { exact: true })).toHaveCount(0);

      await expect(host).toHaveURL(roomUrl);
      await expect(host.getByTestId("room-code")).toHaveText(code);
      await seatedTwo(host);
      await seatedTwo(guest);
    }
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});

test("online — a session replaced by a second tab is stated, and re-entering the lobby reconnects", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ locale: "it-IT" });
  const first = await context.newPage();
  await openApp(first, baseURL!);
  await registerNewAccount(first, uniqueUsername("e2erepl"));
  await goToOnlineLobby(first);

  const second = await context.newPage();
  await openApp(second, baseURL!);

  await expect(first.getByText(it["sessionReplaced.title"])).toBeVisible();
  await first.getByRole("button", { name: it["common.backToMenu"] }).click();
  await expect(first.getByText(it["sessionReplaced.title"])).toHaveCount(0);

  await second.close();
  await goToOnlineLobby(first);
  await expect(first.getByRole("button", { name: it["onlineLobby.createRoom"] })).toBeEnabled();
  await expect(first.getByText(it["sessionReplaced.title"])).toHaveCount(0);
  await context.close();
});

test("online — an offline friend is listed, found by name and sent the room's link", async ({
  page,
  baseURL,
  browser,
}) => {
  test.setTimeout(2 * 60_000);
  await openApp(page, baseURL!);
  const host = uniqueUsername("e2ehost");
  await registerNewAccount(page, host);

  const friend = uniqueUsername("e2eaway");
  const other = await browser.newContext({ locale: "it-IT" });
  try {
    const otherPage = await other.newPage();
    await openApp(otherPage, baseURL!);
    await registerNewAccount(otherPage, friend);
    expect((await otherPage.request.post(`${baseURL}/api/friends/add`, { data: { username: host } })).status()).toBe(200);
    const incoming = (await (await page.request.get(`${baseURL}/api/friends/requests`)).json()) as { id: string }[];
    expect((await page.request.post(`${baseURL}/api/friends/accept/${incoming[0].id}`)).status()).toBe(200);
  } finally {
    await other.close();
  }

  await goToOnlineLobby(page);
  await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
  await page.getByRole("button", { name: it["room.invite"], exact: true }).click();
  const sheet = page.getByRole("dialog", { name: it["room.inviteFriendsTitle"] });
  await expect(sheet.getByText(friend, { exact: true })).toBeInViewport();

  const search = sheet.getByRole("textbox", { name: it["room.friendsSearch"] });
  await search.fill("nessuno");
  await expect(sheet.getByText(it["room.friendsNoMatch"])).toBeVisible();
  await search.fill(friend);

  // No browser of theirs ever asked for notifications: only the link can reach them.
  // A headless browser has no share sheet: the link is copied.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const link = sheet.getByRole("button", { name: it["room.sendLinkA11yLabel"].replace("{{username}}", friend) });
  await link.click();
  await expect(sheet.getByText(it["common.copied"], { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("/join/");
  await expect(link).toBeEnabled();
});

test("online — a link to a room that is gone says why it cannot be joined", async ({ page, baseURL }) => {
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("e2edead"));
  await page.goto(`${baseURL}/join/QQQQQQ`);
  await expect(page.getByRole("alert", { name: it["server.ROOM_NOT_FOUND"] })).toBeVisible();
});
