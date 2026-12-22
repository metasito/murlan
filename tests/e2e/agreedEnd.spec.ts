// The table agrees to end a match one player walked out of: everyone still there is taken to the
// board, whose Home leads to the one lobby, one browser back away from home however many tables
// were opened from it. Three people, since one walking out on a table of two ends it with no vote.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, goToOnlineLobby, joinRoom, startRoom } from "./helpers/online";
import { it as copy } from "../../locales/it";

const PHONE = { width: 844, height: 390 };
const NOTE = '[data-testid^="notice-tableNote"]';
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("an agreed end shows everyone the board, and leaves one lobby behind it — phone landscape", async ({ page, browser, baseURL }) => {
  test.setTimeout(3 * 60_000);
  const others = await Promise.all([0, 1].map(() => browser.newContext({ locale: "it-IT", viewport: PHONE })));
  try {
    const [stays, leaves] = await Promise.all(others.map((c) => c.newPage()));
    await page.setViewportSize(PHONE);
    for (const [p, name] of [[page, "endhost"], [stays, "endstay"], [leaves, "endleft"]] as const) {
      await p.emulateMedia({ reducedMotion: "reduce" });
      await openApp(p, baseURL!);
      await registerNewAccount(p, uniqueUsername(name));
      await goToOnlineLobby(p);
    }
    const code = await createRoom(page, { playerCount: 3, gameMode: "free_for_all" });
    for (const p of [stays, leaves]) await joinRoom(p, code);
    await startRoom(page);
    await leaves.waitForURL(/\/game/);

    await button(leaves, copy["gameTable.settingsA11yLabel"]).click();
    await button(leaves, copy["gameSettingsSheet.exit"]).click();
    await button(leaves, copy["onlineGame.quitConfirmConfirm"]).click();

    for (const p of [page, stays]) {
      await button(p, copy["game.endMatchVoteButton"]).click();
      await button(p, copy["game.endMatchConfirmAction"]).click();
    }
    const home = await stays.getByTestId("btn-home").boundingBox({ timeout: 15_000 });
    const note = await stays.locator(NOTE).boundingBox();
    expect(note!.y, "the table's note clears the board's own button").toBeGreaterThan(home!.y + home!.height);
    for (const p of [page, stays]) {
      await expect(p.getByTestId("btn-home")).toBeEnabled({ timeout: 15_000 });
      await expect(p.getByText(copy["result.tableStops"])).toBeVisible();
      await expect(button(p, copy["game.endMatchWithdrawButton"])).toHaveCount(0);
    }

    await page.getByTestId("btn-home").click();
    await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
    await button(page, copy["room.leaveA11yLabel"]).click();
    await button(page, copy["room.leaveConfirmConfirm"]).click();
    await button(page, copy["onlineLobby.createRoom"]).waitFor();
    await page.goBack();
    await expect(button(page, copy["lobby.titleVsBot"]), "one back from the lobby is home").toBeVisible();
  } finally {
    await Promise.all(others.map((c) => c.close()));
  }
});
