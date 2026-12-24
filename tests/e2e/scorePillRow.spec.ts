// tests/e2e/scorePillRow.spec.ts — the closed score pill holds its whole row in every
// language and at every score, and stays clear of the top seat's name. Only a browser runs the flexbox that shrinks them.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, seedSave } from "./helpers/offlineSeed";
import { openApp } from "./helpers/navigation";
import { atRest } from "./helpers/settle";
import { LOCALE_KEY } from "../../lib/storageKeys";
import { catalogs, SUPPORTED_LOCALES } from "../../shared/i18n";

const SIZES = [[568, 320], [667, 375], [874, 402], [1024, 768], [1440, 900]] as const;
const SCORES = [
  { target: 21, scores: { player_0: 15, player_1: 11, player_2: 16, player_3: 10 } },
  { target: 101, scores: { player_0: 100, player_1: 88, player_2: 101, player_3: 90 } },
];
const ROUNDING = 0.5;
/** Points the row keeps from the pill's ends. */
const MARGIN = 4;
const PLATE = '[data-testid="score-pill-plate"]';

const row = (page: Page) =>
  page.locator(PLATE).evaluate((plate) => {
    const box = (el: Element) => el.getBoundingClientRect();
    const chip = [...plate.children].find((el) => el.querySelector('[data-testid="score-pill-total"]'))!;
    const cells = [...chip.children].map((el) => ({ left: box(el).left, right: box(el).right }));
    const lost = [chip, ...chip.querySelectorAll<HTMLElement>("*")].filter((el) => getComputedStyle(el).display !== "inline").reduce((sum, el) => sum + Math.max(0, el.scrollWidth - el.clientWidth), 0);
    const name = box(document.querySelector('[data-testid="top-seat"] [data-testid="seat-name"]')!);
    return { left: box(plate).left, right: box(plate).right, nameRight: name.right, cells, lost, words: chip.textContent };
  });

for (const locale of SUPPORTED_LOCALES) {
  test(`${locale}: the closed pill's place and points are drawn whole inside it, clear of the top seat's name`, async ({ page, baseURL }) => {
    test.setTimeout(2 * 60_000);
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
    const failures: string[] = [];
    for (const score of SCORES) {
      await seedSave(page, offlineSave({ seats: 4, ...score }), { holdTurn: true });
      await openApp(page, baseURL!);
      await page.getByRole("button", { name: catalogs[locale]["home.resumeGame"] }).click({ timeout: 60_000 });
      await page.locator(PLATE).waitFor();
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await atRest(page, '[data-testid="game-table"]');
        const at = await row(page);
        const where = `${locale} ${width}x${height} "${at.words}"`;
        expect(at.words, where).toContain(`${score.scores.player_0}/${score.target}`);
        expect(at.cells, `${where}: the place and the points`).toHaveLength(2);
        const [place, points] = at.cells;
        if (at.lost > ROUNDING) failures.push(`${where}: the words lose ${at.lost.toFixed(1)}`);
        if (place.left < at.left + MARGIN || points.right > at.right - MARGIN) failures.push(`${where}: the row runs from ${place.left.toFixed(1)} to ${points.right.toFixed(1)} in a pill from ${at.left.toFixed(1)} to ${at.right.toFixed(1)}`);
        if (points.left < place.right) failures.push(`${where}: the points start on the place`);
        if (at.left <= at.nameRight) failures.push(`${where}: the pill from ${at.left.toFixed(1)} meets the top seat's name, to ${at.nameRight.toFixed(1)}`);
      }
    }
    expect(failures).toEqual([]);
  });
}
