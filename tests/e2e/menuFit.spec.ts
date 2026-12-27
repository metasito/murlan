// Every control on a menu screen has to be reachable on the smallest handset
// the app claims to support.
//
// This is the opposite bound to `menuHeight.spec.ts`, which asks whether a
// screen *fills* a tall window. Nothing asked whether it *fits* a short one,
// and on an iPhone SE in landscape the online hub's Crea stanza button — the
// screen's entire purpose — sat below the bottom edge with nothing to scroll
// (#621). A screen can answer this two ways and both are correct: fit inside
// the window, or overflow it and scroll. What is never correct is the third.
//
// Reachability, not visibility-on-arrival, is what is asserted. A control the
// player has to scroll to is a design question; a control they cannot get to
// at all is a correctness floor, and only the floor belongs in a check that
// must never go red at random.

import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { openApp, openWay, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { goToOnlineLobby, createRoom } from "./helpers/online";
import { settled } from "./helpers/settle";
import { PHONES } from "./helpers/phones";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { coarsePictures } from "./helpers/pixels";
import { button, cutKeys, FINISHED, inEveryLanguage, laidOut, SETTLE_CEILING_MS, speak, STATS } from "./helpers/menuPlaces";
import { windowsOf } from "./helpers/menuWindows";
import { CARD_BACK_IDS, TABLE_FELT_IDS } from "../../lib/cosmetics.ts";
import { it } from "../../locales/it.ts";
import { LOCALE_KEY } from "../../lib/storageKeys.ts";

test.use({ reducedMotion: "reduce" });

/** The smallest handset the layout suite claims, read rather than restated. */
const SMALLEST = PHONES.reduce((a, b) => (a.width * a.height <= b.width * b.height ? a : b));

interface Screen {
  name: string;
  open: (page: Page) => Promise<void>;
  /**
   * A control this screen pins, which must be on the window **without
   * scrolling** — not merely reachable.
   *
   * Reachability alone cannot tell a fix from a regression here. Put a scroller
   * over the whole layout and every control on every screen becomes reachable
   * by construction, including the Start button that used to sit fixed at the
   * foot and now rides the content off the bottom. That is the defect #585
   * fixed, and this is what would catch it coming back.
   */
  pinned?: string;
}

// The `scrollable={false}` screens, which are the ones whose overflow had no
// answer. `/(online)/quickmatch` is the fourth and is not here: reaching it
// needs a live matchmaking queue with a second client in it, which is a
// harness this check does not justify — it shares `MenuLayout`'s fallback
// with the three below and nothing about it is screen-specific.
// `app/+not-found.tsx` is a title and one button.
const SCREENS: Screen[] = [
  {
    name: "/lobby",
    pinned: "Inizia partita",
    open: async (page) => {
      await openWay(page, "Gioca contro i bot");
      await page.getByRole("button", { name: "Inizia partita" }).waitFor();
    },
  },
  {
    name: "/(online)",
    open: async (page) => {
      await goToOnlineLobby(page);
    },
  },
  {
    // Its Start comes with the second player; until then a line stands there, and these are the keys fixed at the foot.
    name: "/(online)/room",
    pinned: "Smazzata singola: Una sola smazzata",
    open: async (page) => {
      await goToOnlineLobby(page);
      await createRoom(page, { playerCount: 4, gameMode: "free_for_all" });
    },
  },
  // Not a `scrollable={false}` screen, and here for a different reason: the
  // rename card is a row of two `MenuButton`s, and `fullWidth` defaults true,
  // so a pair of them laid out directly in a `flexDirection: "row"` totals
  // 200% — the first fills the row and the second leaves the screen entirely.
  // That is the same floor from the other direction, and it is the one shape a
  // width check catches that a height check never would.
  {
    name: "/profile (renaming)",
    open: async (page) => {
      await page.goto("/profile");
      await page.getByTestId("btn-rename").click();
      await page.getByRole("button", { name: "Salva" }).waitFor();
    },
  },
];

/**
 * Radios and textboxes count, not only buttons: a screen that puts its primary
 * button inside the window and its player-count picker below it is just as
 * broken. The hub's own defect happened to reach both.
 */
const CONTROL_SELECTOR =
  'button:not([disabled]), [role="button"], [role="radio"], input, textarea';

interface Control {
  label: string;
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Fully inside the window with no scrolling at all. */
  inside: boolean;
  /** …or a scroller below it can bring it the rest of the way down. */
  reachable: boolean;
}

/**
 * Every control, where it sits on arrival, and whether anything could bring it
 * the rest of the way in.
 *
 * One `evaluate`, deliberately: a per-control round trip that asks the browser
 * to scroll to each one in turn leaves the page at a different offset for
 * every measurement, and a control counted from a scrolled page is not being
 * measured in the state the player arrives in.
 *
 * Three things this has to get right, each of which it got wrong first:
 *
 * - The parked banner is excluded **by identity, not by position**.
 *   `NotificationBanner` never returns null; it parks off the top edge with
 *   nothing to say (CLAUDE.md). Discarding everything above y=0 would hide it,
 *   but it would also hide a real top-stranding — and the hub uses two
 *   shrinkable spacers rather than `justifyContent: "center"` precisely
 *   because "centring a block taller than its box pushes the top of it off the
 *   screen, and the shortest phone in landscape is exactly that case"
 *   (`app/(online)/index.tsx`). A control above the fold is the known failure
 *   mode here, so it must not be filtered out by where it happens to sit.
 * - A scroller only reaches **downwards**. Content above a scroll container's
 *   own content box cannot be scrolled back to, so a control whose top is off
 *   the screen is stranded whatever scrollers sit over it.
 * - **Both axes count.** A vertical-only check would have missed the shape it
 *   was added for: `MenuButton` defaults `fullWidth`, so two of them laid out
 *   directly in a `flexDirection: "row"` total 200% and the second leaves the
 *   screen sideways, at a perfectly ordinary height.
 * - `MenuCard` is `overflow: hidden`, so a box can report an in-window
 *   rectangle while its own painted tail is clipped away. `getBoundingClientRect`
 *   has no opinion about that; the ancestor's does.
 *   `menuHeight.spec.ts` names this hole as the one it avoids, and reopening
 *   it here would excuse exactly the failure this check exists for.
 */
async function survey(page: Page): Promise<Control[]> {
  return page.evaluate((selector) => {
    /**
     * What an ancestor's `overflow: hidden` actually leaves of `el`.
     *
     * Two ancestors are deliberately skipped. A **scroller** clips, but its
     * content can be scrolled in, so intersecting against it would report every
     * below-the-fold control as gone — that is `canScrollDownTo`'s question,
     * not this one. The **document** is skipped because the app ships
     * `body { overflow: hidden }` sized to the viewport, so treating it as a
     * clip clamps every control into the window and makes the whole check
     * unfalsifiable: a button below the fold measures as zero-height, gets
     * dropped, and nothing is ever stranded.
     */
    const clippedBy = (el: Element) => {
      const box = el.getBoundingClientRect();
      let { top, bottom, left, right } = box;
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (p === document.body || p === document.documentElement) continue;
        const cs = getComputedStyle(p);
        const scrolls = (v: string) => v === "auto" || v === "scroll";
        if (scrolls(cs.overflowY) || scrolls(cs.overflowX)) {
          // What clips the scroller from outside clips its window, not what can still be scrolled into it.
          if (p.scrollHeight > p.clientHeight + 1 && top >= p.getBoundingClientRect().bottom - 1) return { top, bottom, left, right };
          continue;
        }
        if (cs.overflow === "visible") continue;
        const clip = p.getBoundingClientRect();
        top = Math.max(top, clip.top);
        bottom = Math.min(bottom, clip.bottom);
        left = Math.max(left, clip.left);
        right = Math.min(right, clip.right);
      }
      return { top, bottom, left, right };
    };

    /**
     * A scroller with room left below `el`, which is the only way in.
     *
     * A hidden ancestor is *not* disqualifying on its own — every control on
     * these screens sits inside a `MenuCard`, and a card below the fold rides
     * up with the rest of the content. What disqualifies a control is the clip
     * having actually eaten it, which `clippedBy` answers and the caller checks
     * before asking this.
     */
    const canScrollDownTo = (el: Element): boolean => {
      const box = el.getBoundingClientRect();
      for (let p = el.parentElement; p; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.overflowY !== "auto" && cs.overflowY !== "scroll") continue;
        if (p.scrollHeight <= p.clientHeight + 1) continue;
        const clip = p.getBoundingClientRect();
        if (clip.bottom <= 0 || clip.top >= window.innerHeight) continue;
        if (box.top >= clip.top - 1) return true;
      }
      return false;
    };

    const out = [];
    for (const el of Array.from(document.querySelectorAll(selector))) {
      if (el.closest('[data-testid="notification-banner"]')) continue;
      const raw = el.getBoundingClientRect();
      if (raw.width === 0 || raw.height === 0) continue;
      const box = clippedBy(el);
      const inside =
        box.top >= -1 &&
        box.bottom <= window.innerHeight + 1 &&
        box.left >= -1 &&
        box.right <= window.innerWidth + 1;
      // Half of each side, not a single pixel. A control showing one pixel of
      // itself is not operable, and `> 0` would pass a primary button that had
      // slipped 43 of its 44 below the fold. Half is what clears the one real
      // case measured here — room's back button hangs over the top edge and
      // still shows 31 of its 44pt target — without excusing anything worse.
      const shownH = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0);
      const shownW = Math.min(box.right, window.innerWidth) - Math.max(box.left, 0);
      const onScreen = shownH >= raw.height / 2 && shownW >= raw.width / 2;
      // Whether a real clip has eaten it, as opposed to the window merely not
      // having reached it yet. A control a `MenuCard` has cut away is gone
      // wherever the page is scrolled to; one that is simply further down is
      // not.
      const eaten = box.bottom - box.top < raw.height / 2 || box.right - box.left < raw.width / 2;
      out.push({
        label: el.getAttribute("aria-label") || (el.textContent ?? "").trim() || "unnamed",
        top: Math.round(box.top),
        bottom: Math.round(box.bottom),
        left: Math.round(box.left),
        right: Math.round(box.right),
        inside,
        // A scroller only reaches downwards, so it rescues a control below the
        // fold and never one clipped above it.
        reachable: onScreen || (!eaten && box.top >= -1 && canScrollDownTo(el)),
      });
    }
    return out;
  }, CONTROL_SELECTOR);
}

test(`every control is reachable on an ${SMALLEST.name}: nothing is stranded below the fold of a menu screen`, async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: SMALLEST.width, height: SMALLEST.height });
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("fit"));
  for (const [i, screen] of SCREENS.entries()) {
    await test.step(screen.name, async () => {
      if (i > 0) await page.goto("/");
      await screen.open(page);
      await settled(page, SETTLE_CEILING_MS);

      const controls = await survey(page);
      expect(controls.length, `${screen.name} rendered no controls at all`).toBeGreaterThan(0);

      const where = (c: Control) =>
        `${c.label} (x ${c.left}–${c.right}, y ${c.top}–${c.bottom})`;
      const context = `Every control, for context:\n  ` + controls.map(where).join("\n  ");

      const stranded = controls.filter((c) => !c.reachable);
      expect(
        stranded.map(where),
        `${screen.name} at ${SMALLEST.width}x${SMALLEST.height} — these cannot be reached by scrolling, so ` +
          `the player can never operate them. ${context}`
      ).toEqual([]);

      if (screen.pinned !== undefined) {
        const pin = controls.find((c) => c.label === screen.pinned);
        expect(pin, `${screen.name} never rendered "${screen.pinned}". ${context}`).toBeDefined();
        expect(
          pin!.inside,
          `${screen.name} pins "${screen.pinned}" at the foot, and it has to be on the ` +
            `window without scrolling — it is at ${where(pin!)} in a ` +
            `${SMALLEST.width}x${SMALLEST.height} window. ${context}`
        ).toBe(true);
      }
    });
  }
});

test("/profile's stats fill their grid and a played round names its mode whole, in Albanian", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("stats"));
  await page.route(/\/api\/stats\/(me|history)(\?|$)/, (route) =>
    route.fulfill({ json: route.request().url().includes("history") ? [{ ...FINISHED, gameMode: "teams" }] : STATS })
  );
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, "sq"]);
  const failures: string[] = [];
  const SIZES = [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 874, height: 402 }, { width: 1440, height: 900 }];
  await page.goto("/profile?view=numbers");
  const grid = page.getByTestId("profile-stats");
  await grid.waitFor();
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await settled(page, SETTLE_CEILING_MS);
    const { edge, rights, tiles } = await grid.evaluate((el) => {
      const rows: Record<number, number> = {};
      for (const tile of el.children) {
        const r = tile.getBoundingClientRect();
        rows[Math.round(r.top)] = Math.max(rows[Math.round(r.top)] ?? 0, Math.round(r.right));
      }
      return { edge: Math.round(el.getBoundingClientRect().right), rights: Object.values(rows), tiles: el.children.length };
    });
    expect(tiles, `${size.width}: every number has its tile`).toBeGreaterThan(3);
    if (rights.some((right) => Math.abs(right - edge) > 2)) failures.push(`${size.width}: rows end at ${rights}, the grid at ${edge}`);
  }
  await page.goto("/history");
  const played = page.getByTestId("history-mode").first();
  await played.waitFor();
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await settled(page, SETTLE_CEILING_MS);
    const { text, shown, needed } = await played.evaluate((el) => ({ text: el.textContent, shown: [el.clientWidth, el.clientHeight], needed: [el.scrollWidth, el.scrollHeight] }));
    if (needed.some((need, i) => need > shown[i]! + 1)) failures.push(`${size.width}: "${text}" needs ${needed}px and has ${shown}`);
  }
  expect(failures).toEqual([]);
});

/** An account that has done nothing yet, whom one friend waits for. */
const NOTHING: [RegExp, unknown][] = [
  [/\/api\/friends\/requests/, [{ id: "q1", userId: "u9", username: "Teuta", createdAt: "2026-01-01T00:00:00.000Z" }]],
  [/\/api\/ratings\/me/, { rating: 1000, rounds: 0, provisional: true, season: "2026-12" }],
  [/\/api\/stats\/me/, { ...STATS, roundsPlayed: 0, roundsWon: 0, matchesWon: 0, currentStreak: 0, bestStreak: 0, dailyStreak: 0, bombsPlayed: 0 }],
  [/\/api\/(friends|blocks|ratings|stats)/, []],
];

test("no key is cut where a screen has nothing yet, or only a message", async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  await inEveryLanguage(browser, baseURL!, ["a message", "nothing yet"], async (page, locale, say, part) => {
    const failures: string[] = [];
    const look = async (state: string, whole: string[], goesOn = false) => {
      await settled(page, SETTLE_CEILING_MS);
      for (const size of windowsOf(locale).filter(({ width, height }) => width > height)) {
        await page.setViewportSize(size);
        await laidOut(page);
        failures.push(...(await cutKeys(page, whole, goesOn)).map((told) => `${state} ${size.width}x${size.height}: ${told}`));
      }
    };
    if (part === "a message") {
      await speak(page, locale);
      await page.goto("/auth");
      await page.getByRole("tab", { name: say("auth.tabRegister") }).click();
      const name = uniqueUsername("cut");
      await page.getByLabel(say("auth.usernameLabel"), { exact: true }).fill(name);
      await page.getByLabel(say("auth.emailLabel"), { exact: true }).fill(`${name}@example.test`);
      await page.getByLabel(say("auth.passwordLabel"), { exact: true }).fill("e2e-test-pw");
      await page.getByRole("button", { name: say("auth.tabRegister"), exact: true }).click();
      await page.waitForURL(/\/verify-email/);
      await page.route(/\/api\/auth\/resend-verification/, (route) => route.fulfill({ json: { ok: true } }));
      await button(page, say("verifyEmail.resend")).click();
      await page.getByText(say("verifyEmail.resendSent").split("{{email}}")[0].trim()).first().waitFor();
      await look("a new code sent", [say("verifyEmail.submit"), say("verifyEmail.resend")]);
      await page.route(/\/api\/auth\/verify-email/, (route) => route.fulfill({ json: { ok: true } }));
      await page.getByLabel(say("verifyEmail.codeA11yLabel"), { exact: true }).fill("123456");
      await page.getByRole("button", { name: say("verifyEmail.submit"), exact: true }).click();
      await page.getByRole("button", { name: say("verifyEmail.done"), exact: true }).waitFor();
      await look("verified", [say("verifyEmail.done")]);
      await page.goBack();
      await page.getByRole("button", { name: say("auth.checkEmailContinue"), exact: true }).waitFor();
      await look("check your email", [say("auth.checkEmailContinue")]);
      return failures;
    }

    await registerNewAccount(page, uniqueUsername("cut"));
    await speak(page, locale);
    await page.route(/\/api\//, (route) => {
      const hit = route.request().method() === "GET" && NOTHING.find(([url]) => url.test(route.request().url()));
      return hit ? route.fulfill({ json: hit[1] }) : route.continue();
    });
    for (const [path, whole] of [
      ["/profile", [say("quickmatch.title")]],
      ["/history", [say("quickmatch.title")]],
      ["/leaderboard", [say("quickmatch.title")]],
      ["/friends", (["friends.acceptRequestA11yLabel", "friends.declineRequestA11yLabel"] as const).map((key) => say(key).replace("{{username}}", "Teuta"))],
    ] as const) {
      await page.goto(path);
      await page.getByRole("button", { name: whole[0], exact: true }).first().waitFor();
      await look(path, [...whole], path === "/friends");
    }
    await page.goto("/leaderboard");
    await page.getByRole("tab", { name: say("ladder.scopeFriends") }).click();
    await page.getByRole("button", { name: say("ladder.friendsEmptyAction"), exact: true }).waitFor();
    await look("/leaderboard, friends", [say("ladder.friendsEmptyAction")]);
    return failures;
  });
});

test("a cloth's sample, a back to choose and a phone's table behind them are drawn from more pixels than the screen shows", async ({ browser, baseURL }) => {
  // The app picks its copies by the screen's density, so each is a screen of that density.
  for (const [density, windows] of [[3, [[568, 320], [844, 390], [390, 844]]], [2, [[1180, 820], [820, 1180], [1376, 1032], [1032, 1376]]]] as const) {
    const context = await browser.newContext({ deviceScaleFactor: density, locale: "it-IT" });
    const page = await context.newPage();
    await openApp(page, baseURL!);
    await page.goto("/profile");
    for (const [width, height] of windows) await drawnFromEnough(page, width, height, density);
    await context.close();
  }
});

async function drawnFromEnough(page: Page, width: number, height: number, density: number): Promise<void> {
  // Its own width and not its box's: a card lies turned.
  const pictures = () =>
    // The table behind the page has no copy fine enough for a 13-inch iPad yet (docs/research/2026-12-25-picture-resolution/REPORT.md).
    page.locator(`${density === 3 ? '[data-testid="look-cloth"] [data-testid="table-picture"], ' : ""}[data-testid="look-sample"], :is([data-testid="profile-look"], [data-testid="look-table"]) [data-testid="card-box-back"]`).evaluateAll((all) => {
      const larger = (el: Element | null): number => {
        if (!el) return 1;
        const { a, b } = new DOMMatrix(getComputedStyle(el).transform);
        return Math.hypot(a, b) * larger(el.parentElement);
      };
      return all.map((el) => ({
        of: (el as HTMLElement).dataset.testid,
        has: el.querySelector("img")?.naturalWidth ?? 0,
        w: (el as HTMLElement).offsetWidth * (el as unknown as { currentCSSZoom: number }).currentCSSZoom * larger(el),
      }));
    });
  await page.setViewportSize({ width, height });
  await page.getByTestId("look-sample").first().waitFor();
  await settled(page, SETTLE_CEILING_MS);
  const drawn = await pictures();
  const many = (of: string) => drawn.filter((picture) => picture.of === of).length;
  expect(many("look-sample"), `${width}: samples`).toBeGreaterThan(TABLE_FELT_IDS.length);
  if (density === 3) expect(many("table-picture"), `${width}: the table`).toBeGreaterThan(0);
  expect(many("card-box-back"), `${width}: every back, and the chosen one again`).toBe(CARD_BACK_IDS.length + 1);
  // A sharp one may still be on its way.
  await expect
    .poll(async () => (await pictures()).filter(({ has, w }) => has < w * density).map(({ of, has, w }) => `${of} is ${has} wide and drawn over ${Math.round(w * density)}`), { message: `${width}x${height}` })
    .toEqual([]);
}

/** Only a browser knows how large a picture is drawn: it comes of the layout, the page's zoom and the turn of what it lies on. */
const DEVICES = [
  { on: "a PC", viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  { on: "a phone", viewport: { width: 874, height: 402 }, deviceScaleFactor: 3 },
  { on: "a large tablet", viewport: { width: 1376, height: 1032 }, deviceScaleFactor: 2 },
];

for (const { on, ...screen } of DEVICES) {
  test(`no picture is drawn over more pixels than it has on ${on}`, async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({ ...screen, baseURL, locale: "it-IT", reducedMotion: "reduce" });
    const page = await context.newPage();
    // A sharp one may still be on its way.
    const sharp = (where: string) => expect.poll(() => coarsePictures(page), { message: where, timeout: 20_000 }).toEqual([]);
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("px"));
    await openApp(page, baseURL!);
    await sharp("home");
    for (const path of ["/lobby?mode=bot", "/quickmatch", "/rules", "/friends", "/tutorial"]) {
      await page.goto(path);
      await settled(page, SETTLE_CEILING_MS);
      await sharp(path);
    }
    await page.goto("/profile");
    await page.getByTestId("own-card").click();
    await settled(page, SETTLE_CEILING_MS);
    await sharp("the portrait's back");
    await page.getByRole("tab", { name: it["home.customize"] }).click();
    await page.getByTestId("look-sample").first().waitFor();
    await sharp("personalise");
    await resumeSaved(page, baseURL!, offlineSave({ seats: 4, turn: 0, holding: [["K_hearts", "4_spades"], ["3_clubs"], ["5_hearts"], ["6_spades"]], pile: { cards: ["9_clubs"], by: 2 } }));
    await sharp("the table");
    await context.close();
  });
}
