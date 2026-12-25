// Plays real offline games against bots, end to end, through the rendered UI.
//
// This is the suite that would have caught the exchange-phase freezes and
// the bot-lead deadlock (git history: the fix for three exchange-phase freezes and
// a bot-lead deadlock) — those bugs left the table exactly where
// `driveGameToCompletion` refuses to sit quietly: a played move, or a
// giveback, that never changed the table's state.

import { test, expect } from "../fixtures";
import { it as copy } from "../../../locales/it.ts";
import { openApp, startOfflineGame } from "./navigation";
import { driveHeldGame } from "./heldGame";
import { installVirtualClock, jumpingUnder, waitOnHeldClock } from "./virtualClock";

export interface RoundConfig {
  name: string;
  playerCount: 2 | 3 | 4;
  gameMode: "free_for_all" | "teams";
}

/** Registers one test per config; `offline*.spec.ts` share them out so no file outgrows a shard. */
export function offlineRoundTests(configs: RoundConfig[]) {
  test.describe("offline vs bots — single round, reaches a result", () => {
    for (const config of configs) {
      test(config.name, async ({ page, baseURL, consoleErrors }) => {
        // The deal decides how long a round takes, not the app: the driver selects a candidate and
        // reads the real GIOCA button to find out whether it is legal (helpers/bot.ts). Playwright's own
        // budget is the last resort behind `stallMs`, so it sits far above the slow tail.
        test.setTimeout(5 * 60_000);
        await installVirtualClock(page, 152);
        await jumpingUnder(page, () => openApp(page, baseURL!), { navigates: true });
        await jumpingUnder(page, () => startOfflineGame(page, { ...config, format: "single" }));
        waitOnHeldClock(page);

        await driveHeldGame(page, {
          isFinished: (p) => p.getByTestId("btn-home").isVisible(),
          log: (line) => test.info().annotations.push({ type: "move", description: line }),
        });

        await expect(page).toHaveURL(/\/game/);
        // The board's core claim: someone won, or two teams paid the same drew (docs/GAME-RULES.md §11).
        await expect(page.getByTestId("match-title")).toBeVisible();
        if ((await page.getByTestId("match-title").innerText()) === copy["result.matchDrawTitle"]) {
          expect(config.gameMode, "only teams can draw a round").toBe("teams");
          const totals = (await page.getByTestId("match-row").allInnerTexts()).map((row) => row.match(/(\d+)\s*$/)?.[1]);
          expect(totals, "two teams, each with its total").toEqual([expect.any(String), totals[0]]);
          await expect(page.getByTestId("match-winner-name")).toHaveCount(0);
        } else {
          await expect(page.getByTestId("match-winner-name")).toBeVisible();
        }

        await jumpingUnder(page, async () => {
          await page.getByTestId("btn-home").click();
          await page.waitForURL((url) => url.pathname === "/" || url.pathname === "");
        });

        expect(consoleErrors.entries, "no console errors/warnings during the game").toEqual([]);
      });
    }
  });
}
