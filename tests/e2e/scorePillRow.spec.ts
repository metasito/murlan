// tests/e2e/scorePillRow.spec.ts — the closed score pill holds its whole row, glyphs included, in every
// language and at every score, and stays clear of the turn chip. Only a browser runs the flexbox that shrinks them.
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
/** The mockup px the two glyphs may give up together before the pill grows for them. */
const GIVE = 2.5;
const ROUNDING = 0.5;
const PLATE = '[data-testid="score-pill-plate"]';

const row = (page: Page) =>
  page.locator(PLATE).evaluate((plate) => {
    const box = (el: Element) => el.getBoundingClientRect();
    const chip = [...plate.children].find((el) => el.querySelector('[data-testid="score-pill-total"]'))!;
    const glyphs = [...chip.children].filter((el) => el.tagName === "svg").map((el) => ({ left: box(el).left, right: box(el).right, width: box(el).width, set: Number(el.getAttribute("width")) }));
    const turn = box(document.querySelector('[data-testid="notice-turn"]')!);
    return { left: box(plate).left, right: box(plate).right, turnRight: turn.right, glyphs, words: chip.textContent };
  });

for (const locale of SUPPORTED_LOCALES) {
  test(`${locale}: the closed pill's icon and chevron are drawn whole inside it, clear of the turn chip`, async ({ page, baseURL }) => {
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
        expect(at.glyphs, `${where}: the icon and the chevron`).toHaveLength(2);
        const [icon, chevron] = at.glyphs;
        const unit = icon.set / 11;
        const lost = at.glyphs.reduce((sum, g) => sum + g.set - g.width, 0);
        if (lost > GIVE * unit + ROUNDING) failures.push(`${where}: the glyphs lose ${lost.toFixed(1)} of ${(icon.set + chevron.set).toFixed(1)}`);
        if (icon.left < at.left || chevron.right > at.right - 7 * unit) failures.push(`${where}: the row runs to ${chevron.right.toFixed(1)} in a pill to ${at.right.toFixed(1)}`);
        if (at.left <= at.turnRight) failures.push(`${where}: the pill from ${at.left.toFixed(1)} meets the turn chip's ${at.turnRight.toFixed(1)}`);
      }
    }
    expect(failures).toEqual([]);
  });
}
