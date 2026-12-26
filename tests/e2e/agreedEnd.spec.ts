// The table agrees to end a match one player walked out of: everyone still there is taken to the
// page that says so, whose Home leads home, and the one lobby stays one browser back away from it however many
// tables were opened. Three people, since one walking out on a table of two ends it with no vote.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { voteToEnd } from "./helpers/endVote";
import { createRoom, goToOnlineLobby, joinRoom, startRoom } from "./helpers/online";
import { it as copy } from "../../locales/it";

const PHONE = { width: 844, height: 390 };
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("an agreed end tells everyone so, and leaves one lobby behind it — phone landscape", async ({ page, browser, baseURL }) => {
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

    for (const p of [page, stays]) await voteToEnd(p);
    for (const p of [page, stays]) {
      const end = p.getByTestId("match-stopped");
      await expect(end.getByTestId("btn-home")).toBeEnabled({ timeout: 15_000 });
      await expect(end.getByText(copy["onlineGame.agreedEndBody"]).last()).toBeVisible();
      await expect(p.getByTestId("game-table"), "the table is gone").toHaveCount(0);
      await expect(p.locator('[data-testid^="notice-"]:not([data-testid="notice-offline"])'), "and nothing says it a second time").toHaveCount(0);
    }

    await page.getByTestId("btn-home").click();
    await expect(button(page, copy["lobby.titleVsBot"]), "Home leads home").toBeVisible();
    await goToOnlineLobby(page);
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
