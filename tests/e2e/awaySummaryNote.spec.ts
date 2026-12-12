// tests/e2e/awaySummaryNote.spec.ts — the away summary never hides the seat across, the pile or the hand (#2283).
//
// The offline table raises the summary as it opens (`e2e.awaySummary`), the way a seat reclaimed from a
// bot hears it online, so the routing and the plate measured are the shipped ones. In Italian, the longest,
// and Albanian.
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { DEAL_SIZE, offlineSave, seedSave } from "./helpers/offlineSeed";
import { openApp } from "./helpers/navigation";
import { PHONES } from "./helpers/phones";
import { captureGameState, captureStateById, seatedSituation, type CaptureState } from "../../lib/captureStates";
import { E2E_AWAY_SUMMARY_KEY } from "../../lib/storageKeys";
import { it as italian } from "../../locales/it";
import { sq } from "../../locales/sq";

const NOTE = '[data-testid^="notice-tableNote"]';
const BANNER = '[data-testid="notification-banner"]';
const HAND = '[data-testid^="hand-card-"]';
/** How far a note may reach over the resting hand's top edge. */
const HAND_REACH = 4;
const SMALLEST_LANDSCAPE = PHONES[0];
const SMALLEST_PORTRAIT = { name: "iPhone SE, portrait", width: 375, height: 667 };
const SUMMARY = { points: 12, cards: 13, rounds: 3 };

const OVER_A_PILE: CaptureState = {
  ...captureStateById("lamp-bottom")!,
  id: "away-over-a-pile",
  situation: seatedSituation("away-over-a-pile", 4, 0, { by: 3, cards: "K_hearts K_diamonds" }),
};

type Box = { x: number; y: number; w: number; h: number };
const boxes = (page: Page, selector: string): Promise<Box[]> =>
  page.evaluate(
    (s) =>
      [...document.querySelectorAll(s)].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      }),
    selector
  );
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

for (const [locale, words] of [["it-IT", italian], ["sq-AL", sq]] as const) {
  test.describe(locale, () => {
    test.use({ locale });

    /** `openCaptureState`, resumed by the home's own button in this locale. */
    async function openWithSummary(page: Page, baseURL: string, viewport: { width: number; height: number }) {
      await page.setViewportSize(viewport);
      await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [E2E_AWAY_SUMMARY_KEY, JSON.stringify(SUMMARY)] as const);
      const save = offlineSave({ seats: OVER_A_PILE.playerCount, hand: DEAL_SIZE[OVER_A_PILE.playerCount], turn: OVER_A_PILE.turn });
      await seedSave(page, { ...save, gameState: captureGameState(OVER_A_PILE) }, { holdTurn: true });
      await openApp(page, baseURL);
      await page.getByRole("button", { name: words["home.resumeGame"] }).click();
      await page.locator('[data-testid="game-table"]').waitFor({ timeout: 30_000 });
    }

    test(`the summary is the table's, clear of the seat across, the pile and the hand — ${SMALLEST_LANDSCAPE.name}`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await openWithSummary(page, baseURL!, SMALLEST_LANDSCAPE);
      const note = page.locator(NOTE);
      await expect(note, "the table says the summary itself").toContainText(words["onlineGame.awayTitle"], { timeout: 30_000 });
      await expect.poll(() => note.evaluate((el) => getComputedStyle(el).opacity), { message: "the note fully shown" }).toBe("1");

      const [plate] = await boxes(page, NOTE);
      const across = await boxes(page, '[data-testid="top-seat"]');
      const pile = await boxes(page, '[data-testid="pile-card"]');
      const hand = await boxes(page, HAND);
      expect(across, "the seat across is on the table").toHaveLength(1);
      expect(pile.length, "the pile holds cards").toBeGreaterThan(0);
      expect(hand.length, "the hand is dealt").toBeGreaterThan(0);
      expect(overlaps(plate!, across[0]!), `the note ${JSON.stringify(plate)} covers the seat across ${JSON.stringify(across[0])}`).toBe(false);
      for (const card of pile) expect(overlaps(plate!, card), `the note ${JSON.stringify(plate)} covers a pile card ${JSON.stringify(card)}`).toBe(false);
      const handTop = Math.min(...hand.map((card) => card.y));
      expect(plate!.y + plate!.h - handTop, `the note ${JSON.stringify(plate)} reaches over the hand's top edge at ${handTop}`).toBeLessThanOrEqual(HAND_REACH);
      expect(plate!.x >= 0 && plate!.x + plate!.w <= SMALLEST_LANDSCAPE.width, "the note stays inside the window").toBe(true);
      await expect(page.locator(BANNER), "no banner over the table").not.toContainText(words["onlineGame.awayTitle"]);
    });

    test(`with the table turned away, the summary is the banner's — ${SMALLEST_PORTRAIT.name}`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      await openWithSummary(page, baseURL!, SMALLEST_PORTRAIT);
      await expect(page.locator(BANNER), "the banner says it").toContainText(words["onlineGame.awayTitle"], { timeout: 30_000 });
      await expect(page.locator(NOTE), "no note under a table nobody can see").toHaveCount(0);
    });
  });
}
