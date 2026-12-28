// The open-and-compare steps both tableRects specs share: the table is drawn where `tableRects` says.
import type { Page } from "@playwright/test";
import { expect } from "../fixtures";
import { seedSave } from "./offlineSeed";
import { openApp } from "./navigation";
import { setSafeArea } from "./safeArea";
import { DRAWN, misfits, settled } from "./drawnRects";
import type { OfflineSave } from "../../../lib/offlineSave";
import { LOCALE_KEY } from "../../../lib/storageKeys";
import { catalogs, type Locale } from "../../../shared/i18n";
import type { EdgeInsets } from "../../../components/tableFrame";
import { brokenRules, tableRects, type TableState } from "../../../components/tableRects";
import { drawnSentence, type DrawnTable } from "../../helpers/tableScenes";

/** One failure leaves the other sizes of its page still judged. */
const soft = expect.configure({ soft: true });

export async function open(page: Page, baseURL: string, save: OfflineSave, locale: Locale, insets: EdgeInsets) {
  await seedSave(page, save, { holdTurn: true });
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
  await openApp(page, baseURL);
  await page.getByRole("button", { name: catalogs[locale]["home.resumeGame"] }).click({ timeout: 60_000 });
  await expect(page.getByTestId("hand-zone")).toBeVisible({ timeout: 30_000 });
  await setSafeArea(page, insets.left, insets.bottom, insets.right, insets.top);
}

/** The open table laid out again in another window and its insets. */
export async function turnTo(page: Page, vp: { width: number; height: number }, insets: EdgeInsets): Promise<void> {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await setSafeArea(page, insets.left, insets.bottom, insets.right, insets.top);
}

export async function check(page: Page, where: string, vp: { width: number; height: number }, insets: EdgeInsets, locale: Locale, table: DrawnTable, { exchange, keepsRules = false, rects = DRAWN, playOnLeft = false }: { exchange?: TableState["exchange"]; keepsRules?: boolean; rects?: typeof DRAWN; playOnLeft?: boolean } = {}) {
  const got = await settled(page, rects);
  const turn = drawnSentence(locale, got.sentence);
  expect(turn, `${where}: the table's sentence reads words a scene says (${got.sentence})`).not.toBeNull();
  const solved = tableRects({ width: vp.width, height: vp.height, insets, locale, playOnLeft, state: { ...table.base, exchange, chips: { turn: turn!, score: got.score } } });
  soft(misfits(got, solved, rects), where).toEqual([]);
  if (keepsRules) soft(brokenRules(solved), `${where}: the solved table breaks its rules`).toEqual([]);
}
