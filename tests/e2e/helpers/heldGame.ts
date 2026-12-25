// Playing an offline table on the held clock (helpers/virtualClock.ts, `waitOnHeldClock`) with the driver written for the real one.
import type { Page } from "@playwright/test";
import { driveGameToCompletion, type DriveOptions } from "./bot.ts";
import { dismissStartAnnouncement } from "./navigation.ts";
import { TABLE } from "./selectors.ts";
import { jump, JUMP_MS, jumpingUnder } from "./virtualClock.ts";

/** `dismissStartAnnouncement`, whose wait for the notice to leave needs the clock to move. */
export async function clearOpeningNotice(page: Page): Promise<void> {
  if ((await page.getByTestId("start-reason-gate").count()) > 0) await jumpingUnder(page, () => dismissStartAnnouncement(page));
}

export function driveHeldGame(page: Page, opts: DriveOptions): Promise<void> {
  return driveGameToCompletion(page, {
    ...opts,
    isFinished: async (p) => {
      if (await opts.isFinished(p)) return true;
      await clearOpeningNotice(p);
      if ((await p.locator(TABLE).count()) === 0) await jump(p, JUMP_MS);
      return false;
    },
  });
}
