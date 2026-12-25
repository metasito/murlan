// Every menu page and sheet, how to come to it with the longest names there are, and what may not happen there.
// The sweep is split over menuFit.spec.ts and menuHeight.spec.ts, as one file is the least a CI shard can carry.
import { expect, test } from "../fixtures";
import type { Page } from "@playwright/test";
import { openApp, registerNewAccount, uniqueUsername } from "./navigation";
import { atRest, settled } from "./settle";
import { drawnOverlaps } from "./drawnOverlaps";
import { ACHIEVEMENTS } from "../../../lib/achievements.ts";
import { LOCALE_KEY, TUTORIAL_PROGRESS_KEY } from "../../../lib/storageKeys.ts";
import { USERNAME_MAX } from "../../../shared/username.ts";
import { en } from "../../../locales/en.ts";
import { it } from "../../../locales/it.ts";
import { sq } from "../../../locales/sq.ts";

export const WORDS = { en, it, sq };
export const LOCALES = ["it", "en", "sq"] as const;
type Say = (key: keyof typeof en) => string;

export const SETTLE_CEILING_MS = 2_000;

/** The shortest phone lying down and a phone upright, where room is least. */
const TIGHTEST = [{ width: 568, height: 320 }, { width: 390, height: 844 }];
/** The roomier windows, each named for the language that shares it. */
const ROOMIER = { it: { width: 667, height: 375 }, en: { width: 844, height: 390 }, sq: { width: 1180, height: 820 } };
/** Every window lying down, from the shortest to the tablet. */
export const LYING = [TIGHTEST[0], ...Object.values(ROOMIER)];
/** The windows a language is looked at in lying down. Albanian, whose words run longest, takes them all. */
export const lyingDown = (locale: keyof typeof WORDS) => (locale === "sq" ? LYING : [TIGHTEST[0], ROOMIER[locale]]);
/** The window a page is opened in, before the sizes it is looked at in. */
export const OPENED_IN = { width: 844, height: 390 };

export const FINISHED = {
  id: "h1", userId: "me", finishedAt: "2026-01-01T00:00:00.000Z", gameMode: "free_for_all", placement: 1, playerCount: 4, points: 3,
  opponents: [], participants: [{ name: "Ana", bot: false }], replayId: null, ratingDelta: null, abandoned: false,
};
export const STATS = {
  userId: "me", roundsPlayed: 12, roundsWon: 5, matchesWon: 2, currentStreak: 1, bestStreak: 3, dailyStreak: 2, bombsPlayed: 4,
  updatedAt: "2026-01-01T00:00:00.000Z",
};

/** Every one in `whole` that is not wholly in sight as the page opens, and every key an edge cuts, but where a list `goesOn` under its fold. */
export async function cutKeys(page: Page, whole: string[], goesOn: boolean): Promise<string[]> {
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

export const ago = (hours: number) => new Date(Date.UTC(2026, 0, 2) - hours * 3_600_000).toISOString();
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
  [/\/api\/stats\/achievements/, ACHIEVEMENTS.map(({ id, nameKey, descKey }, i) => ({ id, nameKey, descKey, unlocked: i < 2, unlockedAt: i < 2 ? ago(90) : null }))],
];

export const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
/** A name, and the way there from wherever the place before it in the list left the page. */
type Place = [string, (page: Page, say: Say) => Promise<unknown>];
/** Home, the ways to play and the pages of a player. */
export const PLAYER_PLACES: Place[] = [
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
  ["profile, goals", async (page, say) => { await page.getByRole("tab", { name: say("profile.achievementsTitle"), exact: true }).click(); }],
  ["profile, numbers", (page) => page.goto("/profile?view=numbers")],
  ["history", (page) => page.goto("/history")],
];
/** The rules and lesson, the settings, and the way to a table with friends. */
export const GUIDE_AND_ROOM_PLACES: Place[] = [
  ["rules", (page) => page.goto("/rules")],
  ["rules, combinations", async (page, say) => { await page.getByRole("tab", { name: say("rules.viewCombos"), exact: true }).click(); }],
  ["rules, questions", async (page, say) => { await page.getByRole("tab", { name: say("rules.viewQuestions"), exact: true }).click(); }],
  ["tutorial, first page", async (page) => { await page.evaluate((key) => window.localStorage.removeItem(key), TUTORIAL_PROGRESS_KEY); await page.goto("/tutorial"); }],
  ["tutorial, a step", async (page) => { await page.evaluate((key) => window.localStorage.setItem(key, "pair"), TUTORIAL_PROGRESS_KEY); await page.goto("/tutorial"); await page.getByTestId("pile-card").first().waitFor(); await page.getByTestId("flight-shadow").first().waitFor({ state: "detached" }); }],
  ["tutorial, last page", async (page) => { await page.evaluate((key) => window.localStorage.setItem(key, "exchange"), TUTORIAL_PROGRESS_KEY); await page.goto("/tutorial"); }],
  ["settings", async (page, say) => { await page.goto("/"); await button(page, say("home.settingsA11yLabel")).click(); }],
  ["settings, account", async (page, say) => { await page.getByRole("tab", { name: say("settings.viewAccount") }).click(); }],
  ["settings, help", async (page, say) => { await page.getByRole("tab", { name: say("settings.viewHelp") }).click(); }],
  ["hub", (page) => page.goto("/(online)")],
  ["waiting room", async (page, say) => { await button(page, say("onlineLobby.createRoom")).click(); await page.getByTestId("room-code").waitFor(); }],
  ["invite sheet", async (page, say) => { await button(page, say("room.invite")).first().click(); }],
];

async function bring(page: Page, waiting: number): Promise<void> {
  await page.goto("/");
  await page.locator('[data-testid="home-mode-tile"] >> visible=true').nth(waiting).waitFor();
  // A card pressed where it waits is gone into; the arrows only turn the hand.
  for (let i = 0; i <= waiting; i++) await page.keyboard.press("ArrowRight");
  await atRest(page, '[data-testid="home-play"]');
}

/** The pairs that touch once the page has come to rest: a resize carries pictures past their neighbours for a moment. */
async function restingOverlaps(page: Page): Promise<string[]> {
  const first = await drawnOverlaps(page);
  if (first.length === 0) return first;
  // fixed wait on purpose: a second look at what a passing touch would have left
  await page.waitForTimeout(500);
  return drawnOverlaps(page);
}

/** Has every list full, under the longest names. */
export const fullLists = (page: Page) =>
  page.route(/\/api\//, (route) => {
    const hit = route.request().method() === "GET" && FULL.find(([url]) => url.test(route.request().url()));
    return hit ? route.fulfill({ json: hit[1] }) : route.continue();
  });

export function nothingTouches(what: string, places: Place[]) {
  for (const locale of LOCALES) {
    test(`nothing drawn on ${what} touches another thing, in ${locale}, with the longest names`, async ({ page, baseURL }) => {
      test.setTimeout(240_000);
      await openApp(page, baseURL!);
      await registerNewAccount(page, uniqueUsername("Wm").padEnd(USERNAME_MAX, "mw"));
      await fullLists(page);
      await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
      const met: string[] = [];
      for (const [place, open] of places) {
        await page.setViewportSize(OPENED_IN);
        await open(page, (key) => WORDS[locale][key]);
        for (const size of [...lyingDown(locale), TIGHTEST[1]]) {
          await page.setViewportSize(size);
          await settled(page, SETTLE_CEILING_MS);
          for (const pair of await restingOverlaps(page)) met.push(`${locale} ${place} ${size.width}x${size.height}: ${pair}`);
        }
      }
      expect(met).toEqual([]);
    });
  }
}
