// tests/e2e/lookScreens.spec.ts — the approved look beyond the table's six scenes (docs/adr/0022): the
// home menu and its notice banner, the settings sheet and the match board, in Albanian, on the stage and
// on a small phone. Re-recorded with look.spec.ts's pictures (docs/agents/suites.md § The approved look).
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { holdStill, drawTable, EXACT, SEED, SETTLE } from "./helpers/lookPicture";
import { matchLostRatedTable, heldTurnTable, playLowest, STAGE } from "./helpers/seededTables";
import { installVirtualClock, stepFrames, stepUntil, takeOver } from "./helpers/virtualClock";
import { OFFLINE_SAVE_KEY, TUTORIAL_SEEN_KEY } from "../../lib/storageKeys";
import { sq } from "../../locales/sq";

/** The table asks a portrait phone to turn on its side, so its small phone is the SE lying down. */
const SIZES = [
  { suffix: "sq", viewport: STAGE, home: STAGE },
  { suffix: "sq-phone", viewport: { width: 667, height: 375 }, home: { width: 375, height: 667 } },
] as const;

/** look.spec.ts's own threshold: card edges and dimmed backs round either way by 1 of 255, run to run. */
const DIMMED_BACKS = 0.0038;
const playSq = playLowest(1, (page) => page.getByTestId("btn-gioca"));

type Scene = (page: Page, baseURL: string) => Promise<void>;
const TABLE_SCENES: { name: string; open: Scene; move?: (page: Page) => Promise<unknown>; threshold?: number }[] = [
  {
    name: "settings-sheet",
    open: heldTurnTable,
    move: (page) => page.getByRole("button", { name: sq["gameTable.settingsA11yLabel"] }).click({ force: true }),
    threshold: DIMMED_BACKS,
  },
  { name: "board-rated", open: matchLostRatedTable, move: playSq, threshold: DIMMED_BACKS },
];

for (const { suffix, viewport, home } of SIZES) {
  test.describe(suffix, () => {
    test.use({ viewport, locale: "sq-AL", deviceScaleFactor: 1, reducedMotion: "reduce" });
    test.skip(process.platform !== "linux", "the pictures are drawn on the CI runner; another system draws other pixels");

    for (const { name, banner } of [{ name: "home-menu", banner: false }, { name: "notice-banner", banner: true }]) {
      test(`${name}-${suffix}`, async ({ page, baseURL }) => {
        test.setTimeout(3 * 60_000);
        await page.setViewportSize(home);
        await installVirtualClock(page, SEED);
        await page.addInitScript((key) => window.localStorage.setItem(key, "1"), TUTORIAL_SEEN_KEY);
        // A save no version of the app reads: home raises its game_info banner, the away summary's own component.
        if (banner) await page.addInitScript((key) => window.localStorage.setItem(key, JSON.stringify({ version: 0 })), OFFLINE_SAVE_KEY);
        await page.goto(baseURL!);
        await takeOver(page);
        await stepUntil(page, () => page.getByRole("button", { name: sq["lobby.titleVsBot"], exact: true }).isVisible(), "the home menu");
        if (banner) await stepUntil(page, () => page.evaluate(() => (document.querySelector('[data-testid="notification-banner"]')?.getBoundingClientRect().top ?? -1) >= 0), "the banner on the screen");
        await stepFrames(page, banner ? 60 : SETTLE);
        await holdStill(page);
        await expect(page).toHaveScreenshot(`${name}-${suffix}.png`, EXACT);
      });
    }

    for (const { name, open, move, threshold = 0 } of TABLE_SCENES) {
      test(`${name}-${suffix}`, async ({ page, baseURL }) => {
        test.setTimeout(3 * 60_000);
        await installVirtualClock(page, SEED);
        await drawTable(page, () => open(page, baseURL!), move && (() => move(page)));
        await expect(page).toHaveScreenshot(`${name}-${suffix}.png`, { ...EXACT, threshold });
      });
    }
  });
}
