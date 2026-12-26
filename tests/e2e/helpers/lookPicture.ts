// The one way the approved look draws a table scene (docs/adr/0022): look.spec.ts and lookScreens.spec.ts both import it.
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { clothPainted, UNLIT_AIR } from "./tableTrace";
import { stepFrames, STEP_MS, stepUntil } from "./virtualClock";

export const SEED = 1255;
/** Past the longest entrance a picture waits for. */
export const SETTLE = Math.ceil(6000 / STEP_MS);

/** Playwright's own threshold lets a colour drift by a fifth. */
export const EXACT = { animations: "allow", threshold: 0, maxDiffPixels: 0 } as const;
/** Card edges and dimmed card backs round either way by 1 of 255, run to run: 0.0038 is the smallest threshold that allows it. */
export const LOOK_THRESHOLD = 0.0038;

/**
 * For `test.use` at a spec's top level. A tile Chromium repaints in part can differ from the same tile painted whole, by up to
 * 23 of 255 along a leaning card's edge, and which of the two a run gets is a matter of timing: every tile is painted whole. Skia rounds a
 * colour by the processor's own instructions, one level apart from one CI machine to another: it takes the common ones.
 */
export const DRAWN_ALIKE = { launchOptions: { args: ["--disable-partial-raster", "--disable-skia-runtime-opts"] } };

/** The scene `open` builds, once its cloth is painted and `move` has run for `frames`. */
export async function drawTable(
  page: Page,
  open: () => Promise<void>,
  move?: () => Promise<unknown>,
  frames = SETTLE
): Promise<void> {
  await open();
  await stepUntil(page, () => clothPainted(page), "the cloth painted");
  await stepFrames(page, SETTLE);
  expect(await clothPainted(page), "the cloth still painted once settled").toBe(true);
  if (move) {
    await move();
    await stepFrames(page, frames);
  }
  await holdStill(page);
}

/** Laid at random on every load, so no picture holds them. */
export async function holdStill(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: UNLIT_AIR });
}
