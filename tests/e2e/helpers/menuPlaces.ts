// Every menu page and sheet, how to come to it with the longest names there are, and what may not happen there.
// The sweep is split over menuSweep.spec.ts and menuHeight.spec.ts, as one file is the least a CI shard can carry.
import { expect, test } from "../fixtures";
import type { Browser, Locator, Page } from "@playwright/test";
import { stageChrome } from "../../../components/rooms/stageChrome.ts";
import { openApp, registerNewAccount, uniqueUsername } from "./navigation";
import { LOCALES, windowsOf, type Locale } from "./menuWindows";
import { atRest, settled } from "./settle";
import { sideBySide } from "./sideBySide";
import { drawnOverlaps } from "./drawnOverlaps";
import { ACHIEVEMENTS } from "../../../lib/achievements.ts";
import { LOCALE_KEY, TUTORIAL_PROGRESS_KEY } from "../../../lib/storageKeys.ts";
import { USERNAME_MAX } from "../../../shared/username.ts";
import { en } from "../../../locales/en.ts";
import { it } from "../../../locales/it.ts";
import { sq } from "../../../locales/sq.ts";

export const WORDS = { en, it, sq };
type Say = (key: keyof typeof en) => string;

export const SETTLE_CEILING_MS = 2_000;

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
/** What the account's own name starts with. */
const OWN = "Wm";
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
/** Home and its cards. */
export const HOME_PLACES: Place[] = [
  ["home, online", (page) => page.goto("/")],
  ["home, second card", nextCard],
  ["home, third card", nextCard],
  ["home, fourth card", nextCard],
];
/** The ways to play, and whom with. */
export const WAYS_IN: Place[] = [
  ["against bots", (page) => page.goto("/lobby?mode=bot")],
  ["pass and play", (page) => page.goto("/lobby?mode=local")],
  ["quick match", (page) => page.goto("/quickmatch")],
  ["friends", (page) => page.goto("/friends")],
  ["ranking", (page) => page.goto("/leaderboard")],
];
/** The formats' names may need two lines in a window no wider than this. */
const LOW_LYING = 667;
/** The pages of a player. */
export const PLAYER_PLACES: Place[] = [
  ["profile", (page) => page.goto("/profile")],
  ["profile, goals", async (page, say) => { await page.getByRole("tab", { name: say("profile.achievementsTitle"), exact: true }).click(); }],
  ["personalise", async (page, say) => { await page.getByRole("tab", { name: say("home.customize") }).click(); await page.getByTestId("profile-look").waitFor(); }],
  ["profile, numbers", (page) => page.goto("/profile?view=numbers")],
  ["history", (page) => page.goto("/history")],
];
/** The rules and the lesson. */
export const GUIDE_PLACES: Place[] = [
  ["rules", (page) => page.goto("/rules")],
  ["rules, combinations", async (page, say) => { await page.getByRole("tab", { name: say("rules.viewCombos"), exact: true }).click(); }],
  ["rules, questions", async (page, say) => { await page.getByRole("tab", { name: say("rules.viewQuestions"), exact: true }).click(); }],
  ["tutorial, first page", async (page) => { await page.evaluate((key) => window.localStorage.removeItem(key), TUTORIAL_PROGRESS_KEY); await page.goto("/tutorial"); }],
  ["tutorial, a step", async (page) => { await page.evaluate((key) => window.localStorage.setItem(key, "pair"), TUTORIAL_PROGRESS_KEY); await page.goto("/tutorial"); await page.getByTestId("pile-card").first().waitFor(); await page.getByTestId("flight-shadow").first().waitFor({ state: "detached" }); }],
  ["tutorial, last page", async (page) => { await page.evaluate((key) => window.localStorage.setItem(key, "exchange"), TUTORIAL_PROGRESS_KEY); await page.goto("/tutorial"); }],
];
/** The settings, and the way to a table with friends. */
export const ROOM_PLACES: Place[] = [
  ["settings", async (page, say) => { await page.goto("/"); await button(page, say("home.settingsA11yLabel")).click(); }],
  ["settings, account", async (page, say) => { await page.getByRole("tab", { name: say("settings.viewAccount") }).click(); }],
  ["settings, help", async (page, say) => { await page.getByRole("tab", { name: say("settings.viewHelp") }).click(); }],
  ["settings, report", async (page, say) => { await button(page, say("settings.reportBug")).click(); await page.getByLabel(say("settings.reportBugFieldA11yLabel")).waitFor(); }],
  ["hub", (page) => page.goto("/(online)")],
  ["waiting room", async (page, say) => { await button(page, say("onlineLobby.createRoom")).click(); await page.getByTestId("room-code").waitFor(); }],
  ["invite sheet", async (page, say) => { await button(page, say("room.invite")).first().click(); }],
];

async function nextCard(page: Page): Promise<void> {
  await page.locator('[data-testid="home-mode-tile"] >> visible=true').first().waitFor();
  // A card pressed where it waits is gone into; the arrows only turn the hand.
  await page.keyboard.press("ArrowRight");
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

/**
 * What the server is asked for from the next page on, answered inside the page: a `page.route` would turn off the
 * browser's cache, and every page then fetches and compiles the whole game anew.
 */
export const answered = (page: Page, table: readonly [RegExp, unknown][]) =>
  page.addInitScript((answers) => {
    const asked = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const { url, method } = input instanceof Request ? input : { url: String(input), method: init?.method ?? "GET" };
      const hit = method === "GET" && answers.find(([source]) => new RegExp(source).test(url));
      return hit ? new Response(hit[1], { headers: { "Content-Type": "application/json" } }) : asked(input, init);
    };
  }, table.map(([url, json]) => [url.source, JSON.stringify(json)] as const));

/** What has no account: the settings and the look, which then stand on their own. */
export const SIGNED_OUT_PLACES: Place[] = [
  ["settings, signed out", async (page, say) => { await signOut(page); await page.goto("/"); await button(page, say("home.settingsA11yLabel")).click(); }],
  ["settings, account, signed out", async (page, say) => { await page.getByRole("tab", { name: say("settings.viewAccount") }).click(); }],
  ["settings, help, signed out", async (page, say) => { await page.getByRole("tab", { name: say("settings.viewHelp") }).click(); }],
  ["settings, report, signed out", async (page, say) => { await button(page, say("settings.reportBug")).click(); await page.getByLabel(say("settings.reportBugFieldA11yLabel")).waitFor(); }],
  ["personalise, signed out", async (page) => { await page.goto("/profile"); await page.getByTestId("profile-look").waitFor(); }],
];

async function signOut(page: Page): Promise<void> {
  await page.context().clearCookies();
  await page.evaluate((keep) => {
    const kept = keep.map((key) => [key, window.localStorage.getItem(key)] as const);
    window.localStorage.clear();
    for (const [key, value] of kept) if (value !== null) window.localStorage.setItem(key, value);
  }, [LOCALE_KEY]);
}

/** Home is a picture of its own; the tutorial's steps and the sheets stand on a table and in a window; the look lays its samples out past the page. */
const OFF_THE_PAGE = /^home|^tutorial, |^settings|^personalise|^invite sheet$/;
/** All of it stands in the window, with nothing to scroll. */
const HELD_WHOLE = /^(settings|personalise|profile, goals)/;

/** What stands past the page's own sides on purpose; its head and its foot nothing does. */
function pastTheSides(place: string, say: Say, what: string): boolean {
  if (what.startsWith(OWN)) return true;
  // A long name is centred under a frame it is wider than, and the keys that turn a long row stand in the margins the row leaves free.
  if (place === "friends") return [say("friends.pageOnA11yLabel"), say("friends.pageBackA11yLabel"), "Wilhelmina_Mammola_"].some((name) => what.startsWith(name));
  if (place === "ranking") return what.includes("Wilhelmina_Mammola_") && what.startsWith(say("playerMenu.openA11yLabel").split("{{username}}")[0]);
  // The outer cards of a fan lean over the edge the fan stands on.
  return place === "rules, combinations" && what === "card-box";
}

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
      for (let p: HTMLElement | null = el; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflow === "visible") continue;
        const c = p.getBoundingClientRect();
        box = { left: Math.max(box.left, c.left), top: Math.max(box.top, c.top), right: Math.min(box.right, c.right), bottom: Math.min(box.bottom, c.bottom) };
      }
      if (box.right - box.left < 2 || box.bottom - box.top < 2) continue;
      out.push({ what: (el.closest("[aria-label]")?.getAttribute("aria-label") ?? el.getAttribute("data-testid") ?? el.textContent ?? "").slice(0, 40), key, ...box });
    }
    return out;
  });

/** What does not stand on the lines every page and room lying down shares: the way back, both sides, the first line and the last. */
async function offTheLines(page: Page, place: string, say: Say): Promise<string[]> {
  const off: string[] = [];
  const { x, span, back, first, last } = stageChrome(page.viewportSize()!, { top: 0, bottom: 0, left: 0, right: 0 });
  const things = await drawn(page);
  const under = things.filter(({ top, bottom }) => (top + bottom) / 2 > back.y + back.h);
  const way = things.filter(({ key }) => key).sort((a, b) => a.left + a.top - b.left - b.top)[0];
  const near = (is: number, line: number) => Math.abs(is - line) <= 1.5;
  const tell = (name: string, thing: (typeof things)[number], is: number, line: number) => off.push(`${name} of "${thing.what}" is ${Math.round(is)}, not ${Math.round(line)}`);
  if (!near(way.left, x) || !near(way.top, back.y) || !near(way.right - way.left, back.w)) tell("the way back", way, way.left, x);
  for (const thing of things.filter(({ what }) => !pastTheSides(place, say, what))) {
    if (thing.left < x - 1.5) tell("the left", thing, thing.left, x);
    if (thing.right > x + span + 1.5) tell("the right", thing, thing.right, x + span);
  }
  for (const thing of under) {
    if (thing.top < first - 1.5) tell("the top", thing, thing.top, first);
    if (thing.bottom > last + 1.5) tell("the foot", thing, thing.bottom, last);
  }
  return off;
}

/** The one line these end on, side by side as they are and with their own sides whole: a finger's breadth of a lip over the page's last. */
const ENDS_ALIKE: Record<string, readonly ("left" | "right")[]> = { profile: ["right"], ranking: ["left", "right"], "settings, help": ["left", "right"] };
const LIP = { least: 2.5, most: 6.5 };
/** The sweep's account still has its address to prove: with that note over them, a profile's keys only fit a window this high, and scroll in a lower one. */
const NOTED = { place: "profile", from: 390 };

async function endsElsewhere(page: Page, columns: readonly ("left" | "right")[]): Promise<string[]> {
  const { last } = stageChrome(page.viewportSize()!, { top: 0, bottom: 0, left: 0, right: 0 });
  const middle = page.viewportSize()!.width / 2;
  const things = await drawn(page);
  // From where its keys begin: a short line that starts there may end before the window's middle.
  const edge = Math.min(...things.filter(({ key, left, right }) => key && (left + right) / 2 > middle).map(({ left }) => left));
  return columns.flatMap((column) => {
    const foot = Math.max(...things.filter(({ left }) => (left < edge - 1.5) === (column === "left")).map(({ bottom }) => bottom));
    return last - foot >= LIP.least && last - foot <= LIP.most ? [] : [`the ${column} ends at ${foot.toFixed(1)}, with the page's last line at ${last.toFixed(1)}`];
  });
}

/** How far each scroller of the page in front goes on past its foot, where it does. */
const goesPastItsFoot = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("*")]
      .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.getBoundingClientRect().height > 0 && el.scrollHeight > el.clientHeight + 1)
      .map((el) => `${el.dataset.testid ?? "a scroller"} holds ${el.scrollHeight} in ${el.clientHeight}`)
  );

/** Home's count of what waits, too close to the word beside it. */
async function crowdedCount(page: Page, say: Say): Promise<string[]> {
  const link = page.getByTestId("home-friends").locator("visible=true");
  const [number, word] = await Promise.all([link.getByText("1", { exact: true }).locator("..").boundingBox(), link.getByText(say("home.friendsLabel"), { exact: true }).boundingBox()]);
  const air = word!.x - number!.x - number!.width;
  return air >= 6 * 0.9 ? [] : [`the count stands ${air.toFixed(1)} from the word beside it`];
}

/** A choice whose words come nearer its key's edge than `least`, or go over a second line where they have to stand on one. */
const cramped = (choices: Locator, many: number, least: number, oneLine: boolean) =>
  choices.evaluateAll((keys, { many, least, oneLine }) => {
    const told = keys.length === many ? [] : [`${keys.length} choices, not ${many}`];
    for (const key of keys) {
      const words = document.createRange();
      words.selectNodeContents(key.querySelector("[dir]")!);
      const [k, w] = [key.getBoundingClientRect(), words.getBoundingClientRect()];
      const air = Math.min(w.left - k.left, k.right - w.right);
      if (air < least) told.push(`"${key.textContent}" has ${air.toFixed(1)} beside it`);
      if (oneLine && new Set([...words.getClientRects()].map(({ top }) => Math.round(top))).size > 1) told.push(`"${key.textContent}" goes over a second line`);
    }
    return told;
  }, { many, least, oneLine });

/**
 * Whether the page stands as it was left by a change of its window: under reduced motion nothing is staggered, so what
 * is waited out is the layout's own rounds, each a few frames after the last.
 */
export const laidOut = (page: Page) =>
  page.evaluate(async (ceiling) => {
    const frame = () => new Promise(requestAnimationFrame);
    const read = () => [...document.querySelectorAll("*")].map((el) => { const r = el.getBoundingClientRect(); return `${r.x},${r.y},${r.width},${r.height}`; }).join("|");
    const end = performance.now() + ceiling;
    let was = "";
    let since = performance.now();
    let still = 0;
    while (performance.now() < end) {
      await frame();
      const now = read();
      if (now !== was) [was, since, still] = [now, performance.now(), 0];
      else if (++still >= 3 && performance.now() - since >= 100) return;
    }
  }, SETTLE_CEILING_MS);

/** A page of its own for each part in each language, all at once: most of a sweep is waiting for a page to come and to rest. */
export async function inEveryLanguage<Part>(browser: Browser, baseURL: string, parts: Part[], run: (page: Page, locale: Locale, say: Say, part: Part) => Promise<string[]>): Promise<void> {
  const told = await sideBySide(
    LOCALES.flatMap((locale) => parts.map((part) => ({ locale, part }))).map(({ locale, part }) => async () => {
      const context = await browser.newContext({ viewport: OPENED_IN, reducedMotion: "reduce" });
      try {
        const page = await context.newPage();
        await openApp(page, baseURL);
        const found = await run(page, locale, (key) => WORDS[locale][key], part);
        return found.map((fault) => `${locale} ${fault}`);
      } catch (cause) {
        throw new Error(`in ${locale}`, { cause });
      } finally {
        await context.close();
      }
    })
  );
  expect(told.flat()).toEqual([]);
}

export const speak = (page: Page, locale: Locale) => page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);

/** Everything a page is looked at for, in one visit to it. Each part of the places begins with a way of its own to its first. */
export function sweep(what: string, parts: Place[][]) {
  test(`${what}: with the longest names nothing touches another thing, every page stands on the same lines, and the settings and the look need no scroll`, async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    await inEveryLanguage(browser, baseURL!, parts, async (page, locale, say, places) => {
      await registerNewAccount(page, uniqueUsername(OWN).padEnd(USERNAME_MAX, "mw"));
      await answered(page, FULL);
      await speak(page, locale);
      const met: string[] = [];
      for (const [place, open] of places) {
        await page.setViewportSize(OPENED_IN);
        await open(page, say);
        // A slow machine answers with an empty page first, and then with one that is still loading.
        await page.getByRole("button").first().waitFor();
        await expect(page.getByRole("progressbar")).toHaveCount(0, { timeout: 30_000 });
        await settled(page, SETTLE_CEILING_MS);
        for (const size of windowsOf(locale)) {
          await page.setViewportSize(size);
          await laidOut(page);
          const lying = size.width > size.height;
          const faults = [
            ...(place.startsWith("personalise") ? [] : await restingOverlaps(page)),
            ...(lying && !OFF_THE_PAGE.test(place) ? await offTheLines(page, place, say) : []),
            ...(lying && size.height <= 390 && ENDS_ALIKE[place] && !(place === NOTED.place && size.height < NOTED.from) ? await endsElsewhere(page, ENDS_ALIKE[place]) : []),
            ...(lying && HELD_WHOLE.test(place) ? [...(await goesPastItsFoot(page)), ...(await cutKeys(page, [], false))] : []),
            ...(lying && place === "home, online" ? await crowdedCount(page, say) : []),
            ...(lying && place === "rules, combinations" ? await cramped(page.getByRole("radio"), 6, 8, false) : []),
            ...(lying && place === "against bots" ? await cramped(page.getByRole("radiogroup", { name: say("lobby.formatLabel"), exact: true }).getByRole("radio"), 3, 3.5, size.width > LOW_LYING) : []),
          ];
          met.push(...faults.map((fault) => `${place} ${size.width}x${size.height}: ${fault}`));
        }
      }
      return met;
    });
  });
}
