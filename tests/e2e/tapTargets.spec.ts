// Every control a player can see must be a control they can actually press.
//
// This exists because of a bug screenshots could not settle: on the online
// lobby in portrait, the "oppure" divider came to rest on top of the create-room
// button and swallowed its taps. The button was visible, enabled, correctly
// labelled and had pointer-events auto — it simply could not be pressed, so no
// room could be created on a phone at all. Nothing in the unit, native or
// existing e2e suites could see it; `document.elementFromPoint` could, in one
// call.
//
// The check is deliberately narrow. Controls legitimately overlap each other —
// the hand fans its cards so that only the last is fully exposed, and that is
// the design, not a defect. What is never legitimate is a control covered at
// its own centre by something inert: a label, a divider, a decorative gradient.
// That is always either a layout mistake or a dead control.
//
// Every `settled` below is deliberately unscoped. Its default reading is the
// interactive controls, which is exactly what this measures, so passing a
// `within` here would widen the wait to elements no assertion reads. That is
// the opposite of the fix other specs in this directory needed, and the reason
// it is written down: a sweep that scopes them all is making this one worse.
import type { Page } from "@playwright/test";
import { NO_SUCH_SCREEN, test, expect } from "./fixtures";
import { openApp, openWay, registerNewAccount, startOfflineGame, uniqueUsername } from "./helpers/navigation";
import { createRoom, goToOnlineLobby, codeField } from "./helpers/online";
import { driveGameToCompletion } from "./helpers/bot";
import { oneCardFromFinishing, resumeSaved } from "./helpers/offlineSeed";
import { card } from "../support/game.ts";
import { settled } from "./helpers/settle";
import { TABLE, TABLE_DEALING } from "./helpers/selectors";
import { sweepSizes } from "./helpers/tapTargets";
import { Reading } from "../../lib/tokens";
import { it as copy } from "../../locales/it";
import { USERNAME_MAX } from "../../shared/username";

test.use({ reducedMotion: "reduce" });

const BANNER = '[data-testid="notification-banner"]';

interface Blocked {
  label: string;
  role: string;
  blockedBy: string;
  /** Both rects, so a failure says where the collision is without a rerun. */
  at: string;
  by: string;
}

interface Sweep {
  blocked: Blocked[];
  /** How many controls were actually examined. */
  considered: number;
}

/**
 * Controls whose centre point belongs to an inert element outside themselves.
 *
 * Runs entirely in the page so it costs one round trip regardless of how many
 * controls a screen has.
 */
async function sweepControls(page: Page): Promise<Sweep> {
  return page.evaluate(() => {
    const INTERACTIVE = new Set(["button", "radio", "switch", "tab", "link", "checkbox"]);

    const roleOf = (el: Element): string =>
      el.getAttribute("role") ?? (el.tagName === "BUTTON" ? "button" : "");

    const isInteractive = (el: Element | null): boolean => {
      for (let n = el; n; n = n.parentElement) {
        if (INTERACTIVE.has(roleOf(n))) return true;
      }
      return false;
    };

    const nameOf = (el: Element): string =>
      (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 50);

    /**
     * Where the element is actually on screen, after every scroll container
     * above it has had its say. An element scrolled below its own list still
     * reports a rect inside the window — it is simply not visible, and probing
     * its centre lands on whatever is drawn there instead.
     */
    const visibleRect = (el: Element): DOMRect | null => {
      let r = el.getBoundingClientRect();
      for (let n = el.parentElement; n; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.overflowY === "visible" && cs.overflowX === "visible") continue;
        const c = n.getBoundingClientRect();
        const left = Math.max(r.left, c.left);
        const top = Math.max(r.top, c.top);
        const right = Math.min(r.right, c.right);
        const bottom = Math.min(r.bottom, c.bottom);
        if (right <= left || bottom <= top) return null;
        r = new DOMRect(left, top, right - left, bottom - top);
      }
      return r;
    };

    const out: Blocked[] = [];
    let considered = 0;
    const controls = Array.from(
      document.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"], [role="switch"]')
    );

    for (const el of controls) {
      if (el.getAttribute("aria-disabled") === "true") continue;
      const r = visibleRect(el);
      // Fully clipped by a scroll container, or off the window: a player
      // cannot see it, so it is not this check's business.
      if (!r || r.width < 4 || r.height < 4) continue;
      if (r.bottom < 0 || r.top > window.innerHeight) continue;
      if (r.right < 0 || r.left > window.innerWidth) continue;
      // A control nested inside another (an icon inside a labelled row) is
      // covered by its own ancestor by construction.
      if (el.parentElement && isInteractive(el.parentElement)) continue;
      considered++;

      const cx = Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1);
      const cy = Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 1);
      const hit = document.elementFromPoint(cx, cy);
      if (!hit || el.contains(hit) || hit.contains(el)) continue;
      // Another control on top is the fanned hand, or a deliberate overlay.
      if (isInteractive(hit)) continue;
      // A screen deliberately covering another — the tutorial pushed over the
      // home menu, the "rotate your device" prompt over the landscape-locked
      // table — buries every control beneath it on purpose. Anything spanning
      // most of the viewport is that, not a stray label sitting on a button.
      const h = hit.getBoundingClientRect();
      const covers = (h.width * h.height) / (window.innerWidth * window.innerHeight);
      if (covers >= 0.5) continue;

      const box = (b: DOMRect) =>
        `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}`;
      out.push({
        label: nameOf(el) || "(unnamed)",
        role: roleOf(el) || el.tagName,
        blockedBy: `${hit.tagName}:${nameOf(hit) || "(no text)"}`,
        at: box(r),
        by: box(h),
      });
    }
    return { blocked: out, considered };
  });
}

/**
 * Asserts nothing on this screen is buried — and that there was something to
 * check. A screen that failed to render, or whose controls stopped matching the
 * selector, would otherwise sweep zero elements and pass for the wrong reason.
 *
 * The floors are measured, not guessed: the first three were set too high and
 * this assertion is what said so. They are deliberately below the real count,
 * since the point is "this screen rendered its controls", not "this screen has
 * exactly N of them" — which would go red every time one is added.
 */
async function expectNoBuriedControls(page: Page, where: string, minControls: number) {
  const { blocked, considered } = await sweepControls(page);
  expect(blocked, where).toEqual([]);
  expect(considered, `${where}: swept ${considered} controls, expected at least ${minControls}`)
    .toBeGreaterThanOrEqual(minControls);
}

const SIZES = [
  { name: "phone portrait", width: 390, height: 844 },
  { name: "phone landscape", width: 844, height: 390 },
  { name: "tablet landscape", width: 1280, height: 720 },
];

/**
 * Armed before the app loads, resolves once the table has said it is dealing and then that it is
 * not. The deal starts with the table and may land before the opening notice is tapped away, so
 * asking the table afterwards whether it is dealing can come too late.
 */
async function watchDeal(page: Page): Promise<() => Promise<unknown>> {
  await page.addInitScript(({ table, dealing }) => {
    new MutationObserver((changes) => {
      if (changes.some((c) => c.oldValue === "true" && (c.target as Element).matches(table))) document.documentElement.dataset.dealLanded = "";
    }).observe(document, { subtree: true, attributeFilter: [dealing], attributeOldValue: true });
  }, { table: TABLE, dealing: TABLE_DEALING });
  return () => page.locator("html[data-deal-landed]").waitFor({ state: "attached", timeout: 15_000 });
}

for (const size of SIZES) {
  test(`no control is buried on the menus — ${size.name}`, async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: size.width, height: size.height });

    await openApp(page, baseURL!);
    await settled(page, 2500);
    await expectNoBuriedControls(page, "home", 6);
    await sweepSizes(page, "home");

    await page.getByRole("button", { name: "Impostazioni" }).first().click();
    await expect(page.getByRole("button", { name: "Chiudi impostazioni" })).toBeVisible();
    await settled(page, 1500);
    await sweepSizes(page, "settings", [], [copy["settings.closeA11yLabel"]]);
    await page.getByRole("tab", { name: copy["settings.viewHelp"] }).click();
    await settled(page, 1500);
    await sweepSizes(page, "settings, help and account", [], [copy["settings.closeA11yLabel"]]);
    await page.getByRole("button", { name: "Chiudi impostazioni" }).click();
    await settled(page, 1500);

    await openWay(page, copy["lobby.titleVsBot"]);
    await settled(page, 1500);
    await expectNoBuriedControls(page, "offline lobby, 4 players", 13);

    await page.getByRole("radio", { name: "2 giocatori", exact: true }).click();
    await settled(page, 1200);
    await expectNoBuriedControls(page, "offline lobby, 2 players", 13);

    await sweepSizes(page, "offline lobby");
    await page.getByRole("button", { name: copy["lobby.start"], exact: true }).scrollIntoViewIfNeeded();
    await settled(page, 1200);
    await sweepSizes(page, "offline lobby, start", [], [copy["lobby.start"]]);

    await page.goto(`${baseURL!}/rules`);
    await settled(page, 2500);
    await sweepSizes(page, "rules");
    await page.getByRole("tab", { name: copy["rules.viewCombos"], exact: true }).click();
    await settled(page, 1200);
    await sweepSizes(page, "rules, combinations");
    await page.getByRole("tab", { name: copy["rules.viewQuestions"], exact: true }).click();
    await settled(page, 1200);
    await sweepSizes(page, "rules, questions", [], [copy["rules.faq.q1"]]);
  });

  // The table forces landscape (components/GameTable.tsx), so in portrait the
  // only thing on screen is the rotate-your-device prompt. Declaring the test
  // only for landscape says that, where a runtime skip would just look like
  // coverage nobody reads.
  if (size.height > size.width) continue;

  test(`no control is buried on the game table — ${size.name}`, async ({ page, baseURL }) => {
    test.setTimeout(2 * 60_000);
    await page.setViewportSize({ width: size.width, height: size.height });

    await page.emulateMedia({ reducedMotion: "no-preference" });
    const dealLanded = await watchDeal(page);
    await openApp(page, baseURL!);
    await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all", format: "match" });
    // The table holds still through its entry beat before the deal, long enough to pass for settled.
    await dealLanded();
    await expect(page.locator(TABLE)).toHaveAttribute(TABLE_DEALING, "false");
    await settled(page, 5000);

    const pill = page.getByTestId("score-pill");
    await expect(pill).toHaveAttribute("aria-expanded", "false");
    await expectNoBuriedControls(page, "game table, 4 players", 10);
    await sweepSizes(page, "game table");

    await pill.click();
    await expect(pill).toHaveAttribute("aria-expanded", "true");
    await settled(page, 500);
    await expectNoBuriedControls(page, "game table, the score pill open", 10);
    await sweepSizes(page, "game table, the score pill open");
  });
}

// The screen this check was written for. Its two sections carry `flex: 1` for
// the landscape row where they sit side by side; stacked in the portrait
// ScrollView that made them overlap, and the "oppure" divider settled on top of
// the create-room button and ate its taps.
for (const size of SIZES) {
  test(`no control is buried on the online lobby — ${size.name}`, async ({ page, baseURL }) => {
    test.setTimeout(2 * 60_000);
    await page.setViewportSize({ width: size.width, height: size.height });

    await openApp(page, baseURL!);
    await page.getByRole("button", { name: "Accedi", exact: true }).click();
    await page.waitForURL(/\/auth/);
    await settled(page, 1500);
    await sweepSizes(page, "sign-in");

    await openApp(page, baseURL!);
    // The longest name an account may have: the lobby and the room show it, so they are swept at their widest.
    await registerNewAccount(page, uniqueUsername("tap").padEnd(USERNAME_MAX, "W"));
    await goToOnlineLobby(page);
    await settled(page, 2500);
    await expectNoBuriedControls(page, "online lobby", 6);
    await sweepSizes(page, "online lobby");

    await codeField(page).fill("ZZZZZZ");
    await settled(page, 1500);
    await sweepSizes(page, "online lobby, a code typed");
    await page.getByRole("button", { name: "Guarda" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Stanza non trovata" })).toBeVisible();
    await settled(page, 1500);
    await sweepSizes(page, "online lobby, error banner", [], [copy["common.close"]]);
    await page.getByRole("button", { name: copy["common.close"] }).click();
    await settled(page, 1500);

    // The waiting room carries the most controls of any menu screen, and it lays them out
    // differently in each orientation.
    await createRoom(page, { playerCount: 4, gameMode: "free_for_all" });
    await settled(page, 2500);
    await expectNoBuriedControls(page, "room, waiting for players", 4);
    await sweepSizes(page, "room, waiting for players", [], [copy["common.copy"], copy["room.share"]]);
    await page.getByRole("button", { name: copy["room.invite"], exact: true }).first().click();
    await settled(page, 1500);
    await sweepSizes(page, "room, who may sit");
  });

  test(`no control is buried on the profile and ladder — ${size.name}`, async ({ page, baseURL }) => {
    test.setTimeout(2 * 60_000);
    await page.setViewportSize({ width: size.width, height: size.height });

    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("tapp"));
    await page.getByRole("button", { name: copy["profile.title"] }).click();
    await settled(page, 3000);
    await expectNoBuriedControls(page, "profile", 2);
    await sweepSizes(page, "profile");

    await page.getByRole("button", { name: /classifica/i }).first().click();
    await settled(page, 2500);
    // One: the header's back control, which is the screen's only way out.
    await expectNoBuriedControls(page, "leaderboard", 1);
    await sweepSizes(page, "leaderboard");
  });

  test(`no control is undersized on friends or under a banner — ${size.name}`, async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(4 * 60_000);
    const other = await browser.newContext({ locale: "it-IT" });
    try {
      const target = uniqueUsername("tapft");
      const otherPage = await other.newPage();
      await openApp(otherPage, baseURL!);
      await registerNewAccount(otherPage, target);

      await page.setViewportSize({ width: size.width, height: size.height });
      await openApp(page, baseURL!);
      const sender = uniqueUsername("tapfs");
      await registerNewAccount(page, sender);
      await page.getByRole("button", { name: /^Amici/ }).first().click();
      await page.waitForURL(/\/friends/);
      await settled(page, 2500);
      await sweepSizes(page, "friends");

      await page.getByRole("textbox", { name: copy["friends.searchByUsername"] }).fill(target);
      await page.getByRole("button", { name: copy["friends.searchButtonA11yLabel"] }).click();
      await page
        .getByRole("button", { name: copy["friends.sendRequestA11yLabel"].replace("{{username}}", target) })
        .click();
      await expect(page.locator(BANNER)).toContainText(copy["friends.requestSentTitle"], { timeout: 15_000 });
      const cancel = copy["friends.cancelRequestA11yLabel"].replace("{{username}}", target);
      await settled(page, Reading.notice / 4, BANNER);
      await sweepSizes(page, "notification banner");
      await page.getByRole("button", { name: cancel }).scrollIntoViewIfNeeded({ timeout: 15_000 });
      await settled(page, 1500);
      await sweepSizes(page, "friends, request sent", [], [cancel]);

      await otherPage.setViewportSize({ width: size.width, height: size.height });
      await otherPage.getByRole("button", { name: /^Amici/ }).first().click();
      await otherPage.waitForURL(/\/friends/);
      const accept = copy["friends.acceptRequestA11yLabel"].replace("{{username}}", sender);
      const decline = copy["friends.declineRequestA11yLabel"].replace("{{username}}", sender);
      await otherPage.getByRole("button", { name: accept }).scrollIntoViewIfNeeded({ timeout: 15_000 });
      await settled(otherPage, 2500);
      await sweepSizes(otherPage, "friends, incoming request", [], [accept, decline]);

      await otherPage.getByRole("button", { name: accept }).click();
      const friend = otherPage.getByTestId("friend-row");
      await friend.scrollIntoViewIfNeeded({ timeout: 15_000 });
      await settled(otherPage, 2500);
      await sweepSizes(otherPage, "friends, a friend", [], [`${sender}, `]);
      await friend.click();
      await otherPage.getByRole("button", { name: copy["playerMenu.openA11yLabel"].replace("{{username}}", sender) }).waitFor();
      await settled(otherPage, 1500);
      await sweepSizes(otherPage, "friends, a friend's sheet", [], [copy["playerMenu.openA11yLabel"].replace("{{username}}", sender).slice(0, 50)]);
      await otherPage.getByRole("dialog").getByRole("button", { name: copy["common.close"], exact: true }).click();

      await openApp(page, baseURL!);
      await goToOnlineLobby(page);
      await createRoom(page, { playerCount: 4, gameMode: "free_for_all" });
      await page.getByRole("button", { name: copy["room.invite"], exact: true }).first().click();
      await page
        .getByRole("button", { name: copy["room.inviteA11yLabel"].replace("{{username}}", target) })
        .click({ timeout: 15_000 });
      const dismiss = copy["friends.dismissInviteA11yLabel"].replace("{{username}}", sender);
      await otherPage.getByRole("button", { name: dismiss }).scrollIntoViewIfNeeded({ timeout: 15_000 });
      await settled(otherPage, 2500);
      await sweepSizes(otherPage, "friends, a game invite", [], [dismiss]);

      await otherPage.getByRole("button", { name: copy["common.back"] }).locator("visible=true").first().click();
      const invite = otherPage.getByTestId("home-invite").locator("visible=true");
      await expect(invite).toHaveAttribute("aria-label", copy["home.inviteWaiting"].replace("{{name}}", sender));
      // A long name gives way; that it is an invitation never does.
      const over = await invite.evaluate((el) => {
        const said = el.firstElementChild!.firstElementChild!;
        return Math.max(said.scrollWidth - said.clientWidth, el.scrollHeight - el.clientHeight);
      });
      expect(over, "home's invitation is cut short").toBeLessThanOrEqual(1);
    } finally {
      await other.close();
    }
  });
}

for (const size of SIZES.filter((s) => s.width > s.height)) {
  test(`no control is undersized in the table settings sheet — ${size.name}`, async ({ page, baseURL }) => {
    test.setTimeout(2 * 60_000);
    await page.setViewportSize({ width: size.width, height: size.height });

    await resumeSaved(page, baseURL!, oneCardFromFinishing({ seats: 4, length: "single", last: card("5", "hearts") }));
    await settled(page, 2500);

    await page.getByRole("button", { name: "Impostazioni" }).click();
    await expect(page.locator('[data-testid="settings-sheet"]')).toBeVisible();
    await settled(page, 1500);
    await sweepSizes(page, "table settings sheet");
  });

  test(`no control is undersized on the result board — ${size.name}`, async ({ page, baseURL }) => {
    test.setTimeout(4 * 60_000);
    await page.setViewportSize({ width: size.width, height: size.height });

    await resumeSaved(page, baseURL!, oneCardFromFinishing({ seats: 4, length: "single", last: card("5", "hearts") }));
    await driveGameToCompletion(page, { isFinished: (p) => p.getByTestId("btn-home").isVisible() });
    await expect(page.getByTestId("btn-new-match")).toBeVisible({ timeout: 15_000 });
    await settled(page, 2500);
    // sweepSizes skips a disabled control, and the actions are disabled until they fade in.
    for (const id of ["btn-home", "btn-new-match"]) {
      await expect(page.getByTestId(id)).not.toHaveAttribute("aria-disabled", "true");
    }
    await sweepSizes(page, "result board");
  });
}

// After an online round: tapTargetsOnlineRound.spec.ts.

// UI-01: a plain View with no ScrollView/maxHeight overflowed the backdrop on
// any viewport shorter than ~725pt — every phone in landscape, an iPhone SE
// in portrait, a laptop browser window. 568pt is inside that range.
// Signed out, so its last control is Terms; the account buttons show only to an account.
test("settings scrolls to its last control at a short viewport", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1200, height: 568 });
  await openApp(page, baseURL!);
  await page.getByRole("button", { name: "Impostazioni" }).click();

  await page.getByRole("tab", { name: copy["settings.viewHelp"] }).click();
  const last = page.getByRole("button", { name: "Termini d'uso" });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
});

// Home does not scroll, and its links are the row most likely to be pushed out of a short window.
test("the home menu holds its last row", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 375, height: 667 });
  await openApp(page, baseURL!);

  await expect(page.getByRole("button", { name: "Impostazioni" })).toBeInViewport({ ratio: 1 });
});

// UI-06: MenuLayout capped its content at 800pt (components/MenuLayout.tsx
// MENU_MAX_W) so a 1920-wide desktop browser does not stretch a menu row a
// metre wide. Swept across the three screens the finding measured directly.
test("every menu screen stays capped at 1920 wide", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await page.setViewportSize({ width: 1920, height: 1080 });

  const assertCapped = async (where: string) => {
    // expo-router keeps prior screens mounted (display:none) during a
    // transition, so more than one menu-content node can exist at once —
    // the visible one is the current screen's.
    const content = page.getByTestId("menu-content").locator("visible=true").last();
    await expect(content, where).toBeVisible();
    // In the menu's own points: a wide browser window draws them larger (`windowZoom`).
    const width = await content.evaluate((el) => (el as HTMLElement).offsetWidth);
    expect(width, `${where}: ${width} points wide`).toBeLessThanOrEqual(840);
  };

  await openApp(page, baseURL!);
  await page.goto(`${baseURL!}${NO_SUCH_SCREEN}`);
  await assertCapped("not-found");

  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("capw"));

  // Profile and leaderboard are reached from the home menu, before ever
  // visiting the online lobby.
  await page.getByRole("button", { name: copy["profile.title"] }).click();
  await settled(page, 1500);
  await page.getByRole("button", { name: /classifica/i }).first().click();
  await settled(page, 1500);
  await assertCapped("leaderboard");

  await openApp(page, baseURL!);
  await goToOnlineLobby(page);
  const [first, last] = await Promise.all([page.getByRole("radiogroup").locator("visible=true").first(), page.getByTestId("code-hollow").locator("visible=true").last()].map(async (el) => ({ box: (await el.boundingBox())!, wide: await el.evaluate((node) => (node as HTMLElement).offsetWidth) })));
  const width = (last.box.x + last.box.width - first.box.x) / (first.box.width / first.wide);
  // A room is as wide as its table, which stops growing at 1068 (components/rooms/roomLayout.ts).
  expect(width, `online lobby: ${width} points wide`).toBeLessThanOrEqual(1068);
});
