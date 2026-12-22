// tests/e2e/screenHeaderHeight.spec.ts — every menu screen's header is one height, SCREEN_HEADER_H, at a
// phone's width: subtitles and right-hand controls included. Only a browser runs flexbox.
import type { Page } from "@playwright/test";
import { NO_SUCH_SCREEN, test, expect } from "./fixtures";
import { SCREEN_HEADER_H } from "../../lib/tokens.ts";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { it as copy } from "../../locales/it";

const PHONE = { width: 390, height: 844 };
// The stack keeps a screen it navigated away from mounted, hidden.
const HEADER = '[data-testid="screen-header"]:visible';
const HALF_PT = 0.5;

async function headerHeight(page: Page, where: string): Promise<number> {
  const header = page.locator(HEADER);
  await expect(header, `${where} shows no screen header`).toHaveCount(1);
  return (await header.boundingBox())!.height;
}

test("every menu screen's header is SCREEN_HEADER_H tall at a phone's width", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(PHONE);
  await openApp(page, baseURL!);

  const heights: Record<string, number> = {};
  for (const path of ["/rules", "/auth", "/lobby?mode=bot", "/tutorial", "/profile", NO_SUCH_SCREEN]) {
    await page.goto(`${baseURL}${path}`);
    heights[path] = await headerHeight(page, path);
  }

  await page.goto(baseURL!);
  await registerNewAccount(page, uniqueUsername("hdr"));
  await page.getByRole("button", { name: copy["onlineLobby.title"], exact: true }).first().click();
  heights["online lobby"] = await headerHeight(page, "the online lobby");
  await page.goto(`${baseURL}/leaderboard`);
  heights["/leaderboard"] = await headerHeight(page, "/leaderboard");

  expect(Object.keys(heights)).toHaveLength(8);
  for (const [where, h] of Object.entries(heights))
    expect(Math.abs(h - SCREEN_HEADER_H), `${where}'s header is ${h} pt, not ${SCREEN_HEADER_H}: ${JSON.stringify(heights)}`).toBeLessThanOrEqual(HALF_PT);
});
