// The one way the approved look draws a table scene (docs/adr/0022): look.spec.ts and lookScreens.spec.ts both end here.
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { UNLIT_AIR } from "./tableTrace";
import { stepFrames, STEP_MS, stepUntil } from "./virtualClock";

export const SEED = 1255;
/** Past the longest entrance a picture waits for. */
export const SETTLE = Math.ceil(6000 / STEP_MS);

/** Playwright's own threshold lets a colour drift by a fifth. */
export const EXACT = { animations: "allow", threshold: 0, maxDiffPixels: 0 } as const;

/** The scene `open` builds, once the Skia felt is drawn and `move` has run for `frames`. */
export async function drawTable(
  page: Page,
  open: () => Promise<void>,
  move?: () => Promise<unknown>,
  frames = SETTLE
): Promise<void> {
  await open();
  await stepUntil(page, () => page.evaluate(() => ((globalThis as { murlanShadowBuilds?: number }).murlanShadowBuilds ?? 0) > 0), "the Skia felt's shadows");
  const felt = await stepFrames<string | undefined>(page, SETTLE, "window.murlanTrace.frames.at(-1)?.felt");
  expect(felt.at(-1), "the felt drawn").toBe("skia");
  if (move) {
    await move();
    await stepFrames(page, frames);
  }
  await holdStill(page);
}

/** Laid at random on every load, so no picture holds them. */
export async function holdStill(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.addStyleTag({ content: UNLIT_AIR });
}
