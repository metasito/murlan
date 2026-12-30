// tests/e2e/homeOrientationOnLoad.spec.ts — home's row of links on a tight
// window still fits the longest of the three locales' words.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { en } from "../../locales/en";
import { it as itCopy } from "../../locales/it";
import { sq } from "../../locales/sq";
import { LOCALE_KEY } from "../../lib/storageKeys";

// Narrower than the phones the other home specs use: the row of links most
// at risk of crowding "Friends"/"Ranking" is the one with the least room.
const LANDSCAPE_TIGHT = { width: 667, height: 375 };

const LOCALES = [
  { key: "it", copy: itCopy },
  { key: "en", copy: en },
  { key: "sq", copy: sq },
] as const;

async function setLocale(page: Page, key: string): Promise<void> {
  await page.evaluate(([k, l]) => window.localStorage.setItem(k, l), [LOCALE_KEY, key] as const);
  await page.reload();
  await page
    .locator('[data-testid="home-friends"]:visible')
    .waitFor({ state: "visible" });
}

/**
 * How many visual lines the element's own text occupies. `getClientRects()`
 * on the element itself answers for its block-level box, always one rect
 * regardless of how the text inside it wraps — a `Range` over its contents
 * is what returns one rect per line.
 */
async function lineCount(page: Page, text: string): Promise<number> {
  return page.getByText(text, { exact: true }).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length;
  });
}

test("Friends and Ranking read as one word each, in every locale, at a tight landscape width", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(LANDSCAPE_TIGHT);
  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("orient"));

  for (const { key, copy } of LOCALES) {
    await setLocale(page, key);

    const friends = copy["home.friendsLabel"];
    const ranking = copy["ladder.title"];

    expect(await lineCount(page, friends), `"${friends}" (${key}) wraps`).toBe(1);
    expect(await lineCount(page, ranking), `"${ranking}" (${key}) wraps`).toBe(1);
  }
});
