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
  await page.getByRole("button", { name: catalogs[locale]["home.returnToTable"] }).click({ timeout: 30_000 });
  await page.locator(TABLE).waitFor({ timeout: 30_000 });
}

async function say(page: Page, phrase: Phrase) {
  await trigger(page).click();
  await page.getByTestId(`phrase-${phrase}`).click();
  await expect(page.locator(TRAY)).toHaveCount(0);
}

async function drawn(page: Page) {
  return page.evaluate(
    ([bubble, clear]) => {
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      };
      return {
        said: [...document.querySelectorAll<HTMLElement>(bubble)].map((el) => ({
          seat: Number(el.dataset.testid!.split("-").at(-1)),
          text: el.innerText,
          box: box(el),
          cut: [...el.querySelectorAll("*")].some((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).textOverflow !== "ellipsis"),
        })),
        clear: clear.flatMap((selector) => [...document.querySelectorAll(selector)].map((el) => ({ selector, box: box(el) }))),
      };
    },
    [BUBBLE, KEPT_CLEAR] as const
  );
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
      const spoken: Phrase[] = ["letsPlay", "oneMore", "wellPlayed", "thanks"];
      const voices = [albanian, english, italian, listener];
      for (const [i, page] of voices.entries()) await say(page, spoken[i]);
      await expect(listener.locator(BUBBLE)).toHaveCount(4);
      await expect(listener.getByTestId("phrase-status").filter({ hasText: words("it", "letsPlay") })).toHaveText(/^.+: .+$/);

      const layout = tableLayout({ ...size, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
      const { said, clear } = await drawn(listener);
      const where = `${size.width}x${size.height}`;
      expect(said.map((s) => s.text.split("\n").at(-1)).sort(), where).toEqual(spoken.map((p) => words("it", p)).sort());
      const mine = said.find((s) => s.text === words("it", "thanks"));
      expect(mine, `${where}: the viewer's own words carry a name`).toBeDefined();
      for (const s of said) {
        const dir = seatDirection(s.seat, mine!.seat, 4);
        const { room } = phrasePlace(layout, dir, "play", false);
        expect(s.cut, `${where}: ${s.text} is cut`).toBe(false);
        expect(s.box.x, `${where}, ${dir}`).toBeGreaterThanOrEqual(room.x - 0.5);
        expect(s.box.x + s.box.w, `${where}, ${dir}`).toBeLessThanOrEqual(room.x + room.w + 0.5);
        expect(s.box.y, `${where}, ${dir}`).toBeGreaterThanOrEqual(room.y - 0.5);
        expect(s.box.y + s.box.h, `${where}, ${dir}`).toBeLessThanOrEqual(room.y + room.h + 0.5);
        expect(clear.filter((c) => over(s.box, c.box)).map((c) => c.selector), `${where}: ${s.text} covers`).toEqual([]);
      }
      expect(clear.length, "the scan found the table").toBeGreaterThan(20);

      const heard = await drawn(english);
      expect(heard.said.map((s) => s.text.split("\n").at(-1))).toContain(words("en", "letsPlay"));
      expect((await drawn(albanian)).said.map((s) => s.text.split("\n").at(-1))).toContain(words("sq", "wellPlayed"));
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
    const tray = (await page.locator(TRAY).boundingBox())!;
    expect(tray.x).toBeGreaterThanOrEqual(0);
    expect(tray.y).toBeGreaterThanOrEqual(0);
    expect(tray.x + tray.width).toBeLessThanOrEqual(SMALLEST.width);
    expect(tray.y + tray.height).toBeLessThanOrEqual(SMALLEST.height);
    const gioca = (await page.getByTestId("btn-gioca").boundingBox())!;
    expect(tray.x + tray.width, "the tray stands over GIOCA").toBeLessThanOrEqual(gioca.x);
    expect(await page.locator(`${TRAY} [role="button"]`).count()).toBe(REACTIONS.length + PHRASES.length);
    await sweepSizes(page, "the reactions tray", [], PHRASES.map((p) => words("it", p)));
    expect(await focused(page), "a tap moved focus into the tray").not.toBe("reaction-laugh");
    await page.getByTestId("reaction-applause").click();
    await expect(page.locator('[data-testid^="reaction-from-"]')).toHaveCount(1);
    await expect(page.locator(TRAY)).toHaveCount(0);

    await page.locator(HAND_CARDS).first().press("Space");
    await expect(page.locator(`${HAND_CARDS}[aria-pressed="true"]`)).toHaveCount(1);
    await trigger(page).press("Enter");
    await expect(page.locator(TRAY)).toHaveCount(1);
    await expect.poll(() => focused(page)).toBe("reaction-laugh");
    await page.keyboard.press("Escape");
    await expect(page.locator(TRAY)).toHaveCount(0);
    expect(await focused(page), "focus was dropped with the tray").toBe("reaction-trigger");
    await expect(page.locator(`${HAND_CARDS}[aria-pressed="true"]`), "closing the tray put the chosen card back").toHaveCount(1);

    await page.keyboard.press("Enter");
    await expect.poll(() => focused(page)).toBe("reaction-laugh");
    for (let i = 0; i < REACTIONS.length; i++) await page.keyboard.press("Tab");
    expect(await focused(page)).toBe(`phrase-${PHRASES[0]}`);
    await page.keyboard.press("Enter");
    await expect(page.locator(BUBBLE)).toHaveText(words("it", PHRASES[0]));
    expect(await focused(page)).toBe("reaction-trigger");
    expect(table.errors).toEqual([]);
  } finally {
    await table.close();
  }
});
