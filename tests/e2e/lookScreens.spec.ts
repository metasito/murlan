// tests/e2e/lookScreens.spec.ts — the approved look beyond the table's six scenes (docs/adr/0022): the
// home menu, the settings sheet, the offline banner and the match board, in Albanian, on the stage and
// on a 375x667 phone. Re-recorded with look.spec.ts's pictures (docs/agents/suites.md § The approved look).
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { setDeviceOffline } from "./helpers/deviceNetwork";
import { holdStill, drawTable, EXACT, SEED, SETTLE } from "./helpers/lookPicture";
import { heldTurnTable, matchLostRatedTable, playLowest, STAGE } from "./helpers/seededTables";
import { installVirtualClock, stepFrames, stepUntil, takeOver } from "./helpers/virtualClock";
import { TUTORIAL_SEEN_KEY } from "../../lib/storageKeys";
import { sq } from "../../locales/sq";

/** The table asks a portrait phone to turn on its side, so its small phone is the SE lying down. */
const SIZES = [
  { suffix: "sq", viewport: STAGE, home: STAGE },
  { suffix: "sq-phone", viewport: { width: 667, height: 375 }, home: { width: 375, height: 667 } },
] as const;

/** Gent's dimmed card backs round either way by 1 of 255, run to run (look.spec.ts). */
const BOARD_THRESHOLD = 0.0038;
const playSq = playLowest(1, (page) => page.getByTestId("btn-gioca"));

type Scene = (page: Page, baseURL: string) => Promise<void>;
const TABLE_SCENES: { name: string; open: Scene; move?: (page: Page) => Promise<unknown>; threshold?: number }[] = [
  {
    name: "settings-sheet",
    open: heldTurnTable,
    move: (page) => page.getByRole("button", { name: sq["gameTable.settingsA11yLabel"] }).click({ force: true }),
  },
  {
    name: "away-banner",
    open: heldTurnTable,
    move: async (page) => {
      await setDeviceOffline(page.context(), page, true);
      await stepUntil(page, () => page.getByTestId("notice-offline").isVisible(), "the offline banner");
    },
  },
  { name: "board-rated", open: matchLostRatedTable, move: playSq, threshold: BOARD_THRESHOLD },
];

for (const { suffix, viewport, home } of SIZES) {
  test.describe(suffix, () => {
    test.use({ viewport, locale: "sq-AL", deviceScaleFactor: 1, reducedMotion: "reduce" });
    test.skip(process.platform !== "linux", "the pictures are drawn on the CI runner; another system draws other pixels");

    test(`home-menu-${suffix}`, async ({ page, baseURL }) => {
      test.setTimeout(3 * 60_000);
      await page.setViewportSize(home);
      await installVirtualClock(page, SEED);
      await page.addInitScript((key) => window.localStorage.setItem(key, "1"), TUTORIAL_SEEN_KEY);
      await page.goto(baseURL!);
      await takeOver(page);
      await stepUntil(page, () => page.getByRole("button", { name: sq["lobby.titleVsBot"], exact: true }).isVisible(), "the home menu");
      await stepFrames(page, SETTLE);
      await holdStill(page);
      await expect(page).toHaveScreenshot(`home-menu-${suffix}.png`, EXACT);
    });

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
