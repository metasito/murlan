// tests/e2e/phrases.spec.ts — a ready-made phrase between real players: picked at one table, read at
// the others in each one's own language, by its speaker's seat and over nothing they need. The rule its
// place comes from is tests/ui-rules/phrasePlaces.test.ts; what only a browser shows is that the
// bubble is drawn there, whole.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openOnlineTable, type OpenedOnlineTable } from "./helpers/onlineTable";
import { sweepSizes } from "./helpers/tapTargets";
import { HAND_CARD_BOXES, HAND_CARDS, TABLE } from "./helpers/selectors";
import { settled } from "./helpers/settle";
import { phrasePlace } from "../../components/phrasePlaces";
import { seatDirection } from "../../components/seatLayout";
import { tableLayout } from "../../components/tableLayout";
import { LOCALE_KEY } from "../../lib/storageKeys";
import { Reading } from "../../lib/tokens";
import { catalogs, type Locale } from "../../shared/i18n";
import { PHRASES, REACTIONS, type Phrase } from "../../shared/reactions";

const SMALLEST = { width: 568, height: 320 };
const SIZES = [SMALLEST, { width: 844, height: 390 }, { width: 1280, height: 800 }];
const TRAY = '[data-testid="reaction-panel"]';
const BUBBLE = '[data-testid^="phrase-from-"]';
/** What a phrase may not cover. */
const KEPT_CLEAR = [HAND_CARD_BOXES, '[data-testid="btn-gioca"]', '[data-testid="btn-passa"]', '[data-testid="notice-turn"]', '[data-testid="score-pill-plate"]', '[data-testid="seat-disc"]', '[data-testid="seat-back"]'];

const words = (locale: Locale, phrase: Phrase) => catalogs[locale][`reactionLayer.phrase.${phrase}`];
const trigger = (page: Page) => page.getByTestId("reaction-trigger");
const focused = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? "nothing");

async function speak(page: Page, locale: Locale) {
  await page.evaluate(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
  await page.reload();
  await page.locator(TABLE).waitFor({ timeout: 30_000 });
}

async function say(page: Page, phrase: Phrase) {
  await trigger(page).click();
  await page.getByTestId(`phrase-${phrase}`).click();
  await expect(page.locator(TRAY)).toHaveCount(0);
}

/** The bubble saying `text`, read whole in the first frame it is on `page`: a phrase stands four seconds, which a loaded machine can spend before a second look. */
async function heard(page: Page, text: string) {
  const read = await page.waitForFunction(
    ({ bubble, text, keptClear }) => {
      const said = [...document.querySelectorAll<HTMLElement>(bubble)].find((el) => el.innerText.split("\n").at(-1) === text);
      if (!said) return null;
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      };
      return {
        seat: Number(said.dataset.testid!.split("-").at(-1)),
        lines: said.innerText.split("\n").length,
        box: box(said),
        cut: [...said.querySelectorAll("*")].some((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).textOverflow !== "ellipsis"),
        clear: keptClear.flatMap((selector) => [...document.querySelectorAll(selector)].map((el) => ({ selector, box: box(el) }))),
      };
    },
    { bubble: BUBBLE, text, keptClear: KEPT_CLEAR },
    { timeout: 20_000 }
  );
  return (await read.jsonValue())!;
}

type Box = { x: number; y: number; w: number; h: number };
const over = (a: Box, b: Box) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

test("a phrase is read by each player in their own language, by its speaker's seat and over nothing", async ({ browser, baseURL }) => {
  test.setTimeout(6 * 60_000);
  const table: OpenedOnlineTable = await openOnlineTable(browser, baseURL!, { playerCount: 4, gameMode: "free_for_all", viewport: SMALLEST });
  try {
    const listener = table.page;
    const [albanian, english, italian] = table.others;
    await speak(albanian, "sq");
    await speak(english, "en");

    for (const size of SIZES) {
      await listener.setViewportSize(size);
      await settled(listener, 5_000);
      await expect(listener.locator(BUBBLE)).toHaveCount(0);
      const layout = tableLayout({ ...size, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
      let mySeat = -1;
      for (const [speaker, phrase] of [[listener, "thanks"], [albanian, "letsPlay"], [english, "oneMore"], [italian, "wellPlayed"]] as const) {
        const text = words("it", phrase);
        const [{ box, seat, lines, cut, clear }] = await Promise.all([heard(listener, text), say(speaker, phrase)]);
        if (speaker === listener) mySeat = seat;
        const dir = seatDirection(seat, mySeat, 4);
        const where = `${size.width}x${size.height}, ${dir}`;
        const { room, named } = phrasePlace(layout, dir, "play", false);
        expect(lines, `${where}: lines of ${text}`).toBe(named ? 2 : 1);
        expect(cut, `${where}: ${text} is cut`).toBe(false);
        expect(box.x, where).toBeGreaterThanOrEqual(room.x - 0.5);
        expect(box.x + box.w, where).toBeLessThanOrEqual(room.x + room.w + 0.5);
        expect(box.y, where).toBeGreaterThanOrEqual(room.y - 0.5);
        expect(box.y + box.h, where).toBeLessThanOrEqual(room.y + room.h + 0.5);
        expect(clear.length, "the scan found the table").toBeGreaterThan(20);
        expect(clear.filter((c) => over(box, c.box)).map((c) => c.selector), `${where}: ${text} covers`).toEqual([]);
      }

      const [, , , spoken] = await Promise.all([
        heard(listener, words("it", "goodGame")),
        heard(english, words("en", "goodGame")),
        heard(albanian, words("sq", "goodGame")),
        listener.waitForFunction((text) => [...document.querySelectorAll('[data-testid="phrase-status"]')].find((el) => el.textContent?.endsWith(text))?.textContent, words("it", "goodGame"), { timeout: 20_000 }),
        say(italian, "goodGame"),
      ]);
      expect(await spoken.jsonValue()).toMatch(/^.+: .+$/);
      await expect(listener.locator(BUBBLE), "words that never left").toHaveCount(0, { timeout: 2 * Reading.notice });
    }
    expect(table.errors).toEqual([]);
  } finally {
    await table.close();
  }
});

test("the tray opens in one tap on the smallest phone, whole and thumb-sized, and answers the keyboard", async ({ browser, baseURL }) => {
  test.setTimeout(3 * 60_000);
  const table = await openOnlineTable(browser, baseURL!, { playerCount: 2, gameMode: "free_for_all", viewport: SMALLEST });
  try {
    const { page } = table;
    await expect(page.locator(TRAY)).toHaveCount(0);
    await trigger(page).click();
    await expect(page.locator(TRAY)).toHaveCount(1);
    expect(await focused(page), "a tap moved focus into the tray").not.toBe("reaction-laugh");
    await Promise.all([page.waitForSelector('[data-testid^="reaction-from-"]'), page.getByTestId("reaction-applause").click()]);
    await expect(page.locator(TRAY)).toHaveCount(0);

    await page.locator(HAND_CARDS).first().press("Space");
    await expect(page.locator(`${HAND_CARDS}[aria-pressed="true"]`)).toHaveCount(1);
    await trigger(page).press("Enter");
    await expect(page.locator(TRAY)).toHaveCount(1);
    await expect.poll(() => focused(page)).toBe("reaction-laugh");
    const tray = (await page.locator(TRAY).boundingBox())!;
    expect(tray.x).toBeGreaterThanOrEqual(0);
    expect(tray.y).toBeGreaterThanOrEqual(0);
    expect(tray.x + tray.width).toBeLessThanOrEqual(SMALLEST.width);
    expect(tray.y + tray.height).toBeLessThanOrEqual(SMALLEST.height);
    const asBox = (r: { x: number; y: number; width: number; height: number }): Box => ({ x: r.x, y: r.y, w: r.width, h: r.height });
    for (const key of ["btn-gioca", "btn-passa"])
      expect(over(asBox(tray), asBox((await page.getByTestId(key).boundingBox())!)), `the tray stands over ${key}`).toBe(false);
    expect(await page.locator(`${TRAY} [role="button"]`).count()).toBe(REACTIONS.length + PHRASES.length);
    await sweepSizes(page, "the reactions tray", [], PHRASES.map((p) => words("it", p)));
    await page.keyboard.press("Escape");
    await expect(page.locator(TRAY)).toHaveCount(0);
    expect(await focused(page), "focus was dropped with the tray").toBe("reaction-trigger");
    await expect(page.locator(`${HAND_CARDS}[aria-pressed="true"]`), "closing the tray put the chosen card back").toHaveCount(1);

    await page.keyboard.press("Enter");
    await expect.poll(() => focused(page)).toBe("reaction-laugh");
    for (let i = 0; i < REACTIONS.length; i++) await page.keyboard.press("Tab");
    expect(await focused(page)).toBe(`phrase-${PHRASES[0]}`);
    await Promise.all([heard(page, words("it", PHRASES[0])), page.keyboard.press("Enter")]);
    expect(await focused(page)).toBe("reaction-trigger");

    await page.keyboard.press("Enter");
    await expect.poll(() => focused(page)).toBe("reaction-laugh");
    for (let i = 0; i < REACTIONS.length + PHRASES.length; i++) await page.keyboard.press("Tab");
    await expect(page.locator(TRAY), "a tray left by Tab stayed open").toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement === document.body), "focus was dropped with the tray").toBe(false);

    await trigger(page).click();
    await expect(page.locator(TRAY)).toHaveCount(1);
    await trigger(page).click();
    await expect(page.locator(TRAY), "the knob's second tap opened the tray again").toHaveCount(0);

    await trigger(page).click();
    await page.getByRole("button", { name: catalogs.it["gameTable.settingsA11yLabel"] }).click();
    await expect(page.getByTestId("settings-sheet")).toHaveCount(1);
    await expect(page.locator(TRAY), "the sheet opened under the tray").toHaveCount(0);
    await expect(trigger(page)).toBeDisabled();
    await trigger(page).click({ force: true });
    await expect(page.locator(TRAY)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-sheet")).toHaveCount(0);
    await expect(trigger(page)).toBeEnabled();

    const menu = page.getByRole("button", { name: catalogs.it["gameTable.settingsA11yLabel"] });
    const report = page.getByRole("button", { name: /^Segnala / });
    await menu.press("Enter");
    await page.getByTestId("sheet-person").press("Enter");
    await expect(report).toBeVisible();
    await expect(page.getByTestId("settings-sheet"), "the sheet stands behind the player's menu").toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(report).toHaveCount(0);
    await expect(menu, "focus was dropped with the player's menu").toBeFocused();
    expect(table.errors).toEqual([]);
  } finally {
    await table.close();
  }
});

test("a reaction whose picture does not come is read as its glyph, and the picture is asked for again", async ({ browser, baseURL, browserErrors }) => {
  test.setTimeout(3 * 60_000);
  let refused = 0;
  let down = true;
  const table = await openOnlineTable(browser, baseURL!, {
    playerCount: 2,
    gameMode: "free_for_all",
    viewport: SMALLEST,
    prepare: async (page) =>
      void (await page.route(/\/(laugh|fire|frustrated|applause|shock|clown|bomb|crown)\.[^/]*webp/, (route) => {
        if (!down) return route.continue();
        refused += 1;
        return route.abort();
      })),
  });
  try {
    const { page, others } = table;
    await trigger(page).click();
    const key = page.getByTestId("reaction-applause");
    await expect(key.getByText("👏"), "the glyph stands in for the picture").toBeVisible();
    expect(refused, "the pictures were refused").toBeGreaterThan(0);
    await Promise.all([others[0].locator('[data-testid^="reaction-from-"]').getByText("👏").waitFor({ timeout: 10_000 }), key.click()]);

    await trigger(page).click();
    await expect(key.getByText("👏")).toBeVisible();
    down = false;
    await expect(key.getByText("👏"), "the picture takes its place back").toHaveCount(0, { timeout: 5_000 });
    await expect(key.locator("img")).toHaveCount(1);
    expect(browserErrors.entries.filter((e) => !e.includes("net::ERR_FAILED")), "nothing but the refused pictures is reported").toEqual([]);
    browserErrors.entries.length = 0;
  } finally {
    await table.close();
  }
});
