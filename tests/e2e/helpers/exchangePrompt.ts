// Reaching the exchange's choice without watching the card that opens it: the receive lifts, flies,
// rests to be read and lands, about 7 s, and only the specs about that flight have to see it.
import { expect, type Page } from "@playwright/test";
import type { OfflineSave } from "../../../lib/offlineSave.ts";
import { resumeOnVirtualClock, resumeSaved } from "./offlineSeed.ts";
import { installVirtualClock, jumpUntil, waitOnHeldClock } from "./virtualClock.ts";

/** Less than one stage of the receive, so each jump arms the next stage's own timers, and far under the gates' watchdog. */
const JUMP_MS = 400;

/** Sends the page's clock on until the table asks for the card back. The page's clock must have been installed before it navigated. */
export async function skipToExchangePrompt(page: Page): Promise<void> {
  await expect(async () => {
    await page.clock.fastForward(JUMP_MS);
    await expect(page.getByTestId("exchange-prompt"), "the exchange asks on the felt").toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 15_000, intervals: [0] });
}

/** `resumeSaved` on a save mid-exchange, the viewer its winner, up to the choice; time runs on from there. */
export async function resumeToExchangePrompt(page: Page, baseURL: string, save: OfflineSave): Promise<void> {
  await page.clock.install();
  await resumeSaved(page, baseURL, save);
  await skipToExchangePrompt(page);
}

/** `resumeToExchangePrompt` for a spec that holds the clock to its end. */
export async function heldAtExchangePrompt(page: Page, baseURL: string, save: OfflineSave): Promise<void> {
  await installVirtualClock(page, 328);
  waitOnHeldClock(page);
  await resumeOnVirtualClock(page, baseURL, save);
  await jumpUntil(page, () => page.getByTestId("exchange-prompt").isVisible(), "the exchange asks on the felt");
}
