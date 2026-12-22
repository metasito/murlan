// tests/e2e/scorePillFirstFrame.spec.ts — the closed score pill is painted at its settled width from its first
// frame, before its words are measured.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, seedSave } from "./helpers/offlineSeed";
import { openApp } from "./helpers/navigation";
import { atRest } from "./helpers/settle";
import { LOCALE_KEY } from "../../lib/storageKeys";
import { catalogs, SUPPORTED_LOCALES } from "../../shared/i18n";

// Glyphs at fractional advances, as phones draw them: headless Chromium on Linux rounds each to a whole pixel.
test.use({ launchOptions: { args: ["--font-render-hinting=none"] } });

const PLATE = '[data-testid="score-pill-plate"]';
const SCORES = [
  { target: 21, scores: { player_0: 15, player_1: 11, player_2: 16, player_3: 10 } },
  { target: 101, scores: { player_0: 100, player_1: 88, player_2: 101, player_3: 90 } },
];
const MOUNTS = [[667, 375], [874, 402], [1440, 900]] as const;
/** The most the plate's width may move between two frames of a table nobody has touched. */
const STEADY = 2;
/** Past the frames the words take to be measured. */
const FRAMES = 30;

/** The plate's width at every frame from its first, on `window.__plate`. */
const recordPlate = (page: Page) =>
  page.addInitScript((selector) => {
    const widths: number[] = ((window as unknown as { __plate: number[] }).__plate = []);
    const sample = () => {
      const plate = document.querySelector(selector);
      if (plate) widths.push(plate.getBoundingClientRect().width);
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }, PLATE);

for (const locale of SUPPORTED_LOCALES) {
  test(`${locale}: the closed pill is one width from its first frame`, async ({ page, baseURL }) => {
    test.setTimeout(2 * 60_000);
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
    await recordPlate(page);
    const failures: string[] = [];
    for (const score of SCORES) {
      await seedSave(page, offlineSave({ seats: 4, ...score }), { holdTurn: true });
      for (const [width, height] of MOUNTS) {
        await page.setViewportSize({ width, height });
        await openApp(page, baseURL!);
        await page.getByRole("button", { name: catalogs[locale]["home.resumeGame"] }).click({ timeout: 60_000 });
        await page.locator(PLATE).waitFor();
        await atRest(page, '[data-testid="game-table"]');
        await page.waitForFunction((n) => (window as unknown as { __plate: number[] }).__plate.length > n, FRAMES);
        const widths = await page.evaluate(() => (window as unknown as { __plate: number[] }).__plate);
        const where = `${locale} ${width}x${height} ${score.scores.player_0}/${score.target}`;
        const runs = widths.filter((w, i) => w !== widths[i - 1]).map((w) => w.toFixed(1));
        if (Math.max(...widths) - Math.min(...widths) > STEADY) failures.push(`${where}: ${runs.join(" then ")}`);
      }
    }
    expect(failures).toEqual([]);
  });
}
