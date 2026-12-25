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
import { atRest, settled } from "./helpers/settle";
import { PHONES } from "./helpers/phones";
import { drawnOverlaps } from "./helpers/drawnOverlaps";
import { stageChrome } from "../../components/rooms/stageChrome.ts";
import { LOCALE_KEY, TUTORIAL_PROGRESS_KEY } from "../../lib/storageKeys.ts";
import { USERNAME_MAX } from "../../shared/username.ts";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";

const WORDS = { en, it, sq };

/** The smallest handset the layout suite claims, read rather than restated. */
const SMALLEST = PHONES.reduce((a, b) => (a.width * a.height <= b.width * b.height ? a : b));

const SETTLE_CEILING_MS = 2_000;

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
    // Its Start button is disabled until the room fills, so it reads as a wait.
    // Fixed at the foot, and the one control this screen must not let scroll.
    name: "/(online)/room",
    pinned: "In attesa di giocatori",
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

test.describe(`every control is reachable on an ${SMALLEST.name}`, () => {
  for (const screen of SCREENS) {
    test(`${screen.name} — nothing is stranded below the fold`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: SMALLEST.width, height: SMALLEST.height });
      await openApp(page, baseURL!);
      await registerNewAccount(page, uniqueUsername("fit"));
      await screen.open(page);
      await settled(page, SETTLE_CEILING_MS);

      // The ticket's own first finding: the capture the original report linked
      // was never in the repo, so the measurement had no artefact behind it.
      await test.info().attach(`${screen.name.replace(/\W+/g, "-")}__se-landscape.png`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });

      const controls = await survey(page);
      expect(controls.length, `${screen.name} rendered no controls at all`).toBeGreaterThan(0);

      const where = (c: Control) =>
        `${c.label} (x ${c.left}–${c.right}, y ${c.top}–${c.bottom})`;
      const context = `Every control, for context:\n  ` + controls.map(where).join("\n  ");

      const stranded = controls.filter((c) => !c.reachable);
      expect(
        stranded.map(where),
        `${SMALLEST.width}x${SMALLEST.height} — these cannot be reached by scrolling, so ` +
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

const FINISHED = {
  id: "h1", userId: "me", finishedAt: "2026-01-01T00:00:00.000Z", gameMode: "free_for_all", placement: 1, playerCount: 4, points: 3,
  opponents: [], participants: [{ name: "Ana", bot: false }], replayId: null, ratingDelta: null, abandoned: false,
};
const STATS = {
  userId: "me", roundsPlayed: 12, roundsWon: 5, matchesWon: 2, currentStreak: 1, bestStreak: 3, dailyStreak: 2, bombsPlayed: 4,
  updatedAt: "2026-01-01T00:00:00.000Z",
};

test("/profile's stats fill their grid and a played round names its mode whole, in Albanian", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("stats"));
  await page.route(/\/api\/stats\/(me|history)(\?|$)/, (route) =>
    route.fulfill({ json: route.request().url().includes("history") ? [{ ...FINISHED, gameMode: "teams" }] : STATS })
  );
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, "sq"]);
  const failures: string[] = [];
  for (const { width, height } of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 874, height: 402 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize({ width, height });
    await page.goto("/profile");
    await page.getByRole("tab", { name: sq["profile.achievementsTitle"], exact: true }).click();
    const grid = page.getByTestId("profile-stats");
    await grid.waitFor();
    await settled(page, SETTLE_CEILING_MS);
    const { edge, rights } = await grid.evaluate((el) => {
      const rows: Record<number, number> = {};
      for (const tile of el.children) {
        const r = tile.getBoundingClientRect();
        rows[Math.round(r.top)] = Math.max(rows[Math.round(r.top)] ?? 0, Math.round(r.right));
      }
      return { edge: Math.round(el.getBoundingClientRect().right), rights: Object.values(rows) };
    });
    expect(rights.length, `${width}: more than one row`).toBeGreaterThan(1);
    if (rights.some((right) => Math.abs(right - edge) > 2)) failures.push(`${width}: rows end at ${rights}, the grid at ${edge}`);

    await page.goto("/history");
    const { text, shown, needed } = await page.getByTestId("history-mode").first().evaluate((el) => ({ text: el.textContent, shown: [el.clientWidth, el.clientHeight], needed: [el.scrollWidth, el.scrollHeight] }));
    if (needed.some((size, i) => size > shown[i]! + 1)) failures.push(`${width}: "${text}" needs ${needed}px and has ${shown}`);
  }
  expect(failures).toEqual([]);
});

/** Every one in `whole` that is not wholly in sight as the page opens, and every key an edge cuts, but where a list `goesOn` under its fold. */
async function cutKeys(page: Page, whole: string[], goesOn: boolean): Promise<string[]> {
  return page.evaluate(([whole, goesOn]) => {
    const told: string[] = [];
    const found = new Set<string>();
    for (const el of document.querySelectorAll('[role="button"], [role="switch"], [role="tab"], input')) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || getComputedStyle(el).visibility === "hidden" || el.closest('[data-testid="notification-banner"], [aria-hidden="true"]')) continue;
      let top = Math.max(0, box.top);
      let bottom = Math.min(innerHeight, box.bottom);
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflowY === "visible") continue;
        const over = p.getBoundingClientRect();
        top = Math.max(top, over.top);
        bottom = Math.min(bottom, over.bottom);
      }
      const seen = Math.max(0, bottom - top);
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
      if (seen > box.height - 1) found.add(name);
      else if (seen > 1 && !goesOn) told.push(`"${name}" shows ${Math.round(seen)} of its ${Math.round(box.height)}`);
    }
    return [...told, ...whole.filter((name) => !found.has(name)).map((name) => `"${name}" is out of sight`)];
  }, [whole, goesOn] as const);
}

/** An account that has done nothing yet, whom one friend waits for. */
const NOTHING: [RegExp, unknown][] = [
  [/\/api\/friends\/requests/, [{ id: "q1", userId: "u9", username: "Teuta", createdAt: "2026-01-01T00:00:00.000Z" }]],
  [/\/api\/ratings\/me/, { rating: 1000, rounds: 0, provisional: true, season: "2026-12" }],
  [/\/api\/stats\/me/, { ...STATS, roundsPlayed: 0, roundsWon: 0, matchesWon: 0, currentStreak: 0, bestStreak: 0, dailyStreak: 0, bombsPlayed: 0 }],
  [/\/api\/(friends|blocks|ratings|stats)/, []],
];

for (const locale of ["it", "en", "sq"] as const) {
  test(`no key is cut where a screen has nothing yet, or only a message, in ${locale}`, async ({ page, baseURL }) => {
    test.setTimeout(240_000);
    const say = (key: keyof typeof en) => WORDS[locale][key];
    const failures: string[] = [];
    const look = async (state: string, whole: string[], goesOn = false) => {
      for (const size of WINDOWS.slice(0, 3)) {
        await page.setViewportSize(size);
        await settled(page, SETTLE_CEILING_MS);
        failures.push(...(await cutKeys(page, whole, goesOn)).map((told) => `${state} ${size.width}x${size.height}: ${told}`));
      }
    };
    await openApp(page, baseURL!);
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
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
    expect(failures).toEqual([]);
  });
}

/** Every kind of window: the shortest phone lying down, two larger, a tablet, and a phone upright. */
const WINDOWS = [{ width: 568, height: 320 }, { width: 667, height: 375 }, { width: 844, height: 390 }, { width: 1180, height: 820 }, { width: 390, height: 844 }];
const ago = (hours: number) => new Date(Date.UTC(2026, 0, 2) - hours * 3_600_000).toISOString();
/** As long as a name may be, in wide letters. */
const LONG = (i: number) => `Wilhelmina_Mammola_${i}`.padEnd(USERNAME_MAX, "mw");
const FULL: [RegExp, unknown][] = [
  [/\/api\/friends\/requests/, [{ id: "q1", userId: "u9", username: LONG(9), createdAt: ago(3) }]],
  [/\/api\/friends\/sent/, [{ id: "q2", userId: "u8", username: LONG(8), createdAt: ago(30) }]],
  [/\/api\/friends\/invites/, []],
  [/\/api\/friends(\?|$)/, [1, 2, 3, 4].map((i) => ({ id: `f${i}`, username: LONG(i), lastSeen: ago(i * 5) }))],
  [/\/api\/blocks/, [{ id: "b1", username: LONG(7) }]],
  [/\/api\/ratings\/(leaderboard|friends)/, [1, 2, 3, 4, 5, 6].map((i) => ({ rank: i, userId: `f${i}`, username: LONG(i), rating: 1420 - i * 31, rounds: 90 - i * 7 }))],
  [/\/api\/ratings\/me/, { rating: 1187, rounds: 41, rank: 14, provisional: false, season: "2026-01" }],
  [/\/api\/stats\/history/, [1, 2, 3].map((i) => ({ ...FINISHED, id: `h${i}`, participants: [1, 2, 3].map((n) => ({ name: LONG(n), bot: false, userId: `f${n}` })), replayId: "r1", ratingDelta: 8 }))],
  [/\/api\/stats\/me/, { ...STATS, roundsPlayed: 1280, roundsWon: 512, bombsPlayed: 230 }],
  [/\/api\/stats\/achievements/, ["first_win", "runner_up"].map((id) => ({ id, unlockedAt: ago(90) }))],
];

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const PLACES: [string, (page: Page, say: (key: keyof typeof en) => string) => Promise<unknown>][] = [
  ["home, online", (page) => page.goto("/")],
  ["home, second card", (page) => bring(page, 0)],
  ["home, third card", (page) => bring(page, 1)],
  ["home, fourth card", (page) => bring(page, 2)],
  ["against bots", (page) => page.goto("/lobby?mode=bot")],
  ["pass and play", (page) => page.goto("/lobby?mode=local")],
  ["quick match", (page) => page.goto("/quickmatch")],
  ["friends", (page) => page.goto("/friends")],
  ["ranking", (page) => page.goto("/leaderboard")],
  ["profile", (page) => page.goto("/profile")],
  ["profile, goals", async (page, say) => { await page.goto("/profile"); await page.getByRole("tab", { name: say("profile.achievementsTitle"), exact: true }).click(); }],
  ["history", (page) => page.goto("/history")],
  ["rules", (page) => page.goto("/rules")],
  ["rules, combinations", async (page, say) => { await page.goto("/rules"); await page.getByRole("tab", { name: say("rules.viewCombos"), exact: true }).click(); }],
  ["rules, questions", async (page, say) => { await page.goto("/rules"); await page.getByRole("tab", { name: say("rules.viewQuestions"), exact: true }).click(); }],
  ["tutorial, first page", async (page) => { await page.evaluate((key) => window.localStorage.removeItem(key), TUTORIAL_PROGRESS_KEY); await page.goto("/tutorial"); }],
  ["tutorial, a step", async (page) => { await page.evaluate((key) => window.localStorage.setItem(key, "pair"), TUTORIAL_PROGRESS_KEY); await page.goto("/tutorial"); await page.getByTestId("pile-card").first().waitFor(); await page.getByTestId("flight-shadow").first().waitFor({ state: "detached" }); }],
  ["tutorial, last page", async (page) => { await page.evaluate((key) => window.localStorage.setItem(key, "exchange"), TUTORIAL_PROGRESS_KEY); await page.goto("/tutorial"); }],
  ["settings", async (page, say) => { await page.goto("/"); await button(page, say("home.settingsA11yLabel")).click(); }],
  ["settings, help and account", async (page, say) => { await page.goto("/"); await button(page, say("home.settingsA11yLabel")).click(); await page.getByRole("tab", { name: say("settings.viewHelp") }).click(); }],
  ["hub", (page) => page.goto("/(online)")],
  ["waiting room", async (page, say) => { await page.goto("/(online)"); await button(page, say("onlineLobby.createRoom")).click(); await page.getByTestId("room-code").waitFor(); }],
  ["invite sheet", async (page, say) => { await button(page, say("room.invite")).first().click(); }],
];

async function bring(page: Page, waiting: number): Promise<void> {
  await page.goto("/");
  await page.locator('[data-testid="home-mode-tile"] >> visible=true').nth(waiting).waitFor();
  for (let i = 0; i <= waiting; i++) await page.keyboard.press("ArrowRight");
  await atRest(page, '[data-testid="home-play"]');
}

/** Home is a picture of its own; the tutorial's steps and the sheets stand on a table and in a window. */
const OFF_THE_PAGE = /^home|^tutorial, |sheet$/;
/** What stands past the page's own lines on purpose. */
const PAST: Record<string, RegExp> = {
  // The keys that turn a long row stand in the margins the row leaves free.
  friends: /^(Altri amici|Amici precedenti)/,
};

/** The page's own drawing: every key, field, word and plate that is seen, cut to what scrolls over it. */
const drawn = (page: Page) =>
  page.evaluate(() => {
    const front = [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.getBoundingClientRect().width > 0).at(-1) ?? document.body;
    const out: { what: string; key: boolean; left: number; top: number; right: number; bottom: number }[] = [];
    for (const el of front.querySelectorAll<HTMLElement>("*")) {
      const key = el.matches('button, input, [role="button"], [role="radio"], [role="tab"], [role="switch"]');
      const words = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim());
      const style = getComputedStyle(el);
      const plate = style.boxShadow !== "none" && parseFloat(style.borderTopLeftRadius) > 0;
      if (!(key || words || plate) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      let r: { left: number; top: number; right: number; bottom: number } = el.getBoundingClientRect();
      if (words && !key) {
        const range = document.createRange();
        range.selectNodeContents(el);
        r = range.getBoundingClientRect();
      }
      let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflow === "visible") continue;
        const c = p.getBoundingClientRect();
        box = { left: Math.max(box.left, c.left), top: Math.max(box.top, c.top), right: Math.min(box.right, c.right), bottom: Math.min(box.bottom, c.bottom) };
      }
      if (box.right - box.left < 2 || box.bottom - box.top < 2) continue;
      out.push({ what: (el.getAttribute("aria-label") ?? el.getAttribute("data-testid") ?? el.textContent ?? "").slice(0, 40), key, ...box });
    }
    return out;
  });

test("every page and every room lying down stands on the same lines: the way back, both sides, the first line and the last", async ({ page, baseURL }) => {
  test.setTimeout(400_000);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("lines"));
  await page.route(/\/api\//, (route) => {
    const hit = route.request().method() === "GET" && FULL.find(([url]) => url.test(route.request().url()));
    return hit ? route.fulfill({ json: hit[1] }) : route.continue();
  });
  const off: string[] = [];
  for (const [place, open] of PLACES) {
    if (OFF_THE_PAGE.test(place)) continue;
    await page.setViewportSize(WINDOWS[2]);
    await open(page, (key) => it[key]);
    for (const size of [WINDOWS[0], WINDOWS[2], WINDOWS[3]]) {
      await page.setViewportSize(size);
      await settled(page, SETTLE_CEILING_MS);
      const { x, span, back, first, last } = stageChrome(size, { top: 0, bottom: 0, left: 0, right: 0 });
      const things = (await drawn(page)).filter(({ what }) => !PAST[place]?.test(what));
      const under = things.filter(({ top, bottom }) => (top + bottom) / 2 > back.y + back.h);
      const way = things.filter(({ key }) => key).sort((a, b) => a.left + a.top - b.left - b.top)[0];
      const near = (is: number, line: number) => Math.abs(is - line) <= 1.5;
      const say = (name: string, thing: (typeof things)[number], is: number, line: number) => off.push(`${place} ${size.width}: ${name} of "${thing.what}" is ${Math.round(is)}, not ${Math.round(line)}`);
      if (!near(way.left, x) || !near(way.top, back.y) || !near(way.right - way.left, back.w)) say("the way back", way, way.left, x);
      for (const thing of things) {
        if (thing.left < x - 1.5) say("the left", thing, thing.left, x);
        if (thing.right > x + span + 1.5) say("the right", thing, thing.right, x + span);
      }
      for (const thing of under) {
        if (thing.top < first - 1.5) say("the top", thing, thing.top, first);
        if (thing.bottom > last + 1.5) say("the foot", thing, thing.bottom, last);
      }
    }
  }
  expect(off).toEqual([]);
});

async function overlapsOf(page: Page, places: typeof PLACES, locale: keyof typeof WORDS): Promise<string[]> {
  const met: string[] = [];
  for (const [place, open] of places) {
    await page.setViewportSize(WINDOWS[2]);
    await open(page, (key) => WORDS[locale][key]);
    for (const size of WINDOWS) {
      await page.setViewportSize(size);
      await settled(page, SETTLE_CEILING_MS);
      for (const pair of await drawnOverlaps(page)) met.push(`${locale} ${place} ${size.width}x${size.height}: ${pair}`);
    }
  }
  return met;
}

for (const locale of ["it", "en", "sq"] as const) {
  test(`nothing drawn on a menu screen touches another thing, in ${locale}, with the longest names`, async ({ page, baseURL }) => {
    test.setTimeout(400_000);
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("Wm").padEnd(USERNAME_MAX, "mw"));
    await page.route(/\/api\//, (route) => {
      const hit = route.request().method() === "GET" && FULL.find(([url]) => url.test(route.request().url()));
      return hit ? route.fulfill({ json: hit[1] }) : route.continue();
    });
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
    const met = await overlapsOf(page, PLACES, locale);
    expect(met).toEqual([]);
  });
}

/** The figures lying down: every one that is in the window is there whole, and its words with it. */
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
      const wide = [...el.querySelectorAll("div")].filter((d) => d.childElementCount === 0 && d.textContent && d.getBoundingClientRect().width > r.width + 1);
      return [...(cut ? [`${name}: cut by the edge`] : []), ...[...words, ...wide].map((d) => `${name}: "${d.textContent}" is wider than its card`)];
    })
  );

test("friends lying down stand whole, however many there are, and the way to the rest is a key", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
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
    for (const size of WINDOWS.slice(0, 4)) {
      await page.setViewportSize(size);
      await page.getByTestId("friend-figure").first().waitFor();
      await settled(page, SETTLE_CEILING_MS);
      const on = button(page, it["friends.pageOnA11yLabel"]);
      for (let turn = 0; turn < many; turn++) {
        for (const fault of await cutFigures(page)) told.push(`${many} at ${size.width}x${size.height}, page ${turn + 1}: ${fault}`);
        if (!(await on.isVisible())) break;
        await on.click();
        await settled(page, SETTLE_CEILING_MS);
      }
      const last = page.getByTestId("friend-figure").filter({ hasText: "Teuta" });
      if (!(await last.isVisible())) told.push(`${many} at ${size.width}x${size.height}: the last one cannot be come to`);
    }
  }
  expect(told).toEqual([]);
});

test("the number of what waits stands clear of the word beside it", async ({ page, baseURL }) => {
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("count"));
  await page.route(/\/api\/friends\/requests/, (route) => route.fulfill({ json: [{ id: "q1", userId: "u9", username: "Teuta", createdAt: ago(3) }] }));
  await page.goto("/");
  for (const size of WINDOWS.slice(0, 4)) {
    await page.setViewportSize(size);
    await settled(page, SETTLE_CEILING_MS);
    const link = page.getByTestId("home-friends");
    const [number, word] = await Promise.all([link.getByText("1", { exact: true }).locator("..").boundingBox(), link.getByText(it["home.friendsLabel"], { exact: true }).boundingBox()]);
    expect(word!.x - number!.x - number!.width, `at ${size.width}x${size.height}`).toBeGreaterThanOrEqual(6 * 0.9);
  }
});

/** How far each scroller of the page in front goes on past its foot, where it does. */
const scrolls = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("*")]
      .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.getBoundingClientRect().height > 0 && el.scrollHeight > el.clientHeight + 1)
      .map((el) => `${el.dataset.testid ?? "a scroller"} holds ${el.scrollHeight} in ${el.clientHeight}`)
  );

for (const locale of ["it", "en", "sq"] as const) {
  test(`settings and personalise do not scroll lying down, signed out and in, in ${locale}`, async ({ page, baseURL }) => {
    test.setTimeout(240_000);
    const say = (key: keyof typeof en) => WORDS[locale][key];
    const told: string[] = [];
    const look = async (view: string) => {
      for (const size of WINDOWS.slice(0, 4)) {
        await page.setViewportSize(size);
        await settled(page, SETTLE_CEILING_MS);
        for (const fault of [...(await scrolls(page)), ...(await cutKeys(page, [], false))]) told.push(`${view} ${size.width}x${size.height}: ${fault}`);
      }
    };
    const both = async (who: string) => {
      await page.goto("/");
      await button(page, say("home.settingsA11yLabel")).click();
      await page.getByRole("tab", { name: say("settings.viewHelp") }).waitFor();
      await look(`${who}, settings`);
      await page.getByRole("tab", { name: say("settings.viewHelp") }).click();
      await look(`${who}, help and account`);
      await button(page, say("settings.reportBug")).click();
      await page.getByLabel(say("settings.reportBugFieldA11yLabel")).waitFor();
      await look(`${who}, report`);
      await page.goto("/profile");
      if (who === "signed in") await page.getByRole("tab", { name: say("home.customize") }).click();
      await page.getByTestId("profile-look").waitFor();
      await look(`${who}, personalise`);
    };
    await page.setViewportSize(WINDOWS[2]);
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("still"));
    await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
    await both("signed in");
    await page.context().clearCookies();
    await page.evaluate(([key, value]) => {
      window.localStorage.clear();
      window.localStorage.setItem(key, value);
    }, [LOCALE_KEY, locale]);
    await both("signed out");
    expect(told).toEqual([]);
  });
}

test("a way to play cards has air on either side of its name, in Albanian", async ({ page, baseURL }) => {
  await page.setViewportSize(WINDOWS[2]);
  await openApp(page, baseURL!);
  await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, "sq"]);
  await page.goto("/rules");
  await page.getByRole("tab", { name: WORDS.sq["rules.viewCombos"], exact: true }).click();
  await page.getByRole("radio").first().waitFor();
  await settled(page, SETTLE_CEILING_MS);
  const air = await page.getByRole("radio").evaluateAll((keys) =>
    keys.map((key) => {
      const words = document.createRange();
      words.selectNodeContents(key.querySelector("[dir]")!);
      const [k, w] = [key.getBoundingClientRect(), words.getBoundingClientRect()];
      return Math.min(w.left - k.left, k.right - w.right);
    })
  );
  expect(air).toHaveLength(6);
  expect(Math.min(...air)).toBeGreaterThanOrEqual(8);
});

test("two things that do touch are told", async ({ page, baseURL }) => {
  await page.setViewportSize(WINDOWS[2]);
  await openApp(page, baseURL!);
  await page.goto("/lobby?mode=bot");
  await button(page, it["lobby.start"]).waitFor();
  await settled(page, SETTLE_CEILING_MS);
  expect(await drawnOverlaps(page)).toEqual([]);
  await page.getByTestId("portrait").nth(1).evaluate((el) => (el.style.transform = "translateX(-24px)"));
  expect((await drawnOverlaps(page)).join()).toContain("picture");
  await page.getByTestId("portrait").nth(1).evaluate((el) => (el.style.transform = "translate(-96px, 60px)"));
  expect((await drawnOverlaps(page)).join(), "a portrait over the name under it").toContain('"');
});
