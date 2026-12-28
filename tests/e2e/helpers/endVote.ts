// The vote to end a match somebody has left: said once over the cloth, and kept in the table's settings.
import type { Page } from "@playwright/test";
import { it as copy } from "../../../locales/it";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** The settings' own key, the sheet opened for it. */
export async function openEndVote(page: Page) {
  await page.getByTestId("menu-dot").waitFor({ timeout: 15_000 });
  await button(page, copy["gameTable.settingsA11yLabel"]).click();
  const key = page.getByTestId("end-match-vote");
  await key.waitFor();
  return key;
}

export async function voteToEnd(page: Page) {
  await (await openEndVote(page)).click();
  await button(page, copy["game.endMatchConfirmAction"]).click();
}
