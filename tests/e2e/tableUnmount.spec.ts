// tests/e2e/tableUnmount.spec.ts — leaving the table throws nothing (#1429): from the
// end-of-match board through Home, and mid-round through the table menu.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { legalGioca } from "./helpers/bot.ts";
import { tap } from "./helpers/press";
import { HAND_CARD_BOXES } from "./helpers/selectors.ts";

function pageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`${err.message}\n${err.stack ?? ""}`));
  return errors;
}

async function playTopCard(page: Page): Promise<void> {
  await tap(page, page.locator(HAND_CARD_BOXES).last());
  await tap(page, legalGioca(page));
}

async function untilHome(page: Page): Promise<void> {
  await page.waitForURL((url) => url.pathname === "/" || url.pathname === "");
  // fixed wait on purpose: the error is thrown frames after the route changes, with no state to wait on.
  await page.waitForTimeout(1_500);
}

test("Home on the end-of-match board leaves the table without an error", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  const errors = pageErrors(page);
  const save = offlineSave({ seats: 2, hand: 1, length: "single" });
  await resumeSaved(page, baseURL!, save);

  await playTopCard(page);
  await page.getByTestId("btn-home").click({ timeout: 30_000 });
  await untilHome(page);

  expect(errors).toEqual([]);
});

test("leaving mid-round through the menu leaves the table without an error", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  const errors = pageErrors(page);
  await resumeSaved(page, baseURL!, offlineSave({ seats: 2 }));

  await playTopCard(page);
  await page.getByRole("button", { name: "Impostazioni" }).click();
  await page.getByRole("button", { name: "Lascia la partita" }).click();
  await page.getByTestId("confirm-accept").click();
  await untilHome(page);

  expect(errors).toEqual([]);
});
