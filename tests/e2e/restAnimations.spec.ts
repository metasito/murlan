// tests/e2e/restAnimations.spec.ts — a resting table halts its ambient animations after REST_PAUSE_S untouched (rule 51):
// the document's own running-animation count, which no native test can read for want of a compositor.
// On the wall clock: a clock jumped past the pause leaves the animations' timeline and the rig's clock apart, and end B re-bakes.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { TABLE } from "./helpers/selectors";
import { skiaOnSoftware, untilSkiaFelt } from "./helpers/tableTrace";
import { tap } from "./helpers/press";
import { SETTINGS_KEY } from "../../lib/storageKeys";
import { REST_PAUSE_S } from "../../components/table/lampRig";

const VIEWPORT = { width: 874, height: 402 };
/** Well under what a resting table shows running (its motes alone are two dozen), well over what a table without them or the gloss would. */
const FLOOR = 10;
/** Frames the lamp must have rested through before the pause is waited out: its deal and glide are over and the table holds the sway. */
const RESTED_FRAMES = 120;
const RESTED = (n: number) => {
  const fs = (window as unknown as { murlanTrace: { frames: { lamp?: { rested?: boolean } | null }[] } }).murlanTrace.frames;
  return fs.length >= n && fs.slice(-n).every((f) => f.lamp?.rested === true);
};

const running = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);

test.use({ reducedMotion: "no-preference", deviceScaleFactor: 1, viewport: VIEWPORT });

test("a table untouched for REST_PAUSE_S runs no animation, and a touch starts them again", async ({ page, baseURL }, info) => {
  test.setTimeout(180_000);
  await skiaOnSoftware(page);
  // The turn clock off, so the viewer's turn outlasts the pause waited out below.
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify({ offlineClock: "off" })]);
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, turn: 0 }), { holdTurn: true });
  await page.locator(TABLE).waitFor();
  await untilSkiaFelt(page);
  await page.locator('[data-testid="air-mote"]').first().waitFor({ state: "attached", timeout: 60_000 });
  await page.waitForFunction(RESTED, RESTED_FRAMES, { timeout: 60_000 });

  await expect.poll(() => running(page), { message: "animations running on a table at rest", timeout: 30_000 }).toBeGreaterThanOrEqual(FLOOR);
  const before = await running(page);

  // fixed wait on purpose: the table must stay untouched for the whole pause, and nothing in the page marks it passing
  await page.waitForTimeout((REST_PAUSE_S + 2) * 1000);
  const paused = await running(page);

  await tap(page, page.locator(TABLE));
  await expect.poll(() => running(page), { message: "animations running after a touch", timeout: 30_000 }).toBeGreaterThanOrEqual(FLOOR);
  const touched = await running(page);

  const seen = { before, paused, touched };
  info.annotations.push({ type: "running animations", description: JSON.stringify(seen) });
  console.log(`running animations: ${JSON.stringify(seen)}`);
  expect(paused, "animations still running after REST_PAUSE_S untouched").toBe(0);
});
