// tests/e2e/look.spec.ts — the game's own approved look, as pictures (docs/adr/0022). A change that
// moves one re-records it (docs/agents/suites.md § The approved look) and the owner approves the new picture.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { botMove, heldTurnTable, matchLostRatedTable, matchLostTable, matchWonTable, playLowest, roundLostTable, roundWonTable, STAGE } from "./helpers/seededTables";
import { UNLIT_AIR } from "./helpers/tableTrace";
import { installVirtualClock, stepFrames, STEP_MS, stepUntil } from "./helpers/virtualClock";

const SEED = 1255;
/** Past the longest entrance a picture waits for. */
const SETTLE = Math.ceil(6000 / STEP_MS);
/** Inside a round result's hold: the next deal, after it, is random. */
const ROUND_HELD = Math.ceil(3000 / STEP_MS);

/** Playwright's own threshold lets a colour drift by a fifth. */
const EXACT = { animations: "allow", threshold: 0, maxDiffPixels: 0 } as const;
/** A picture's colours moved by about 5 of 255, which no eye calls a change. */
const FAINT_TINT = "body::after { content: ''; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; background: rgba(255, 255, 255, var(--tint, 0)); }";

test.use({ viewport: STAGE, deviceScaleFactor: 1, reducedMotion: "reduce" });
test.skip(process.platform !== "linux", "the pictures are drawn on the CI runner; another system draws other pixels");

const PICTURES: { name: string; open: (page: Page, baseURL: string) => Promise<void>; move?: (page: Page) => Promise<unknown>; frames?: number; threshold?: number }[] = [
  { name: "rest", open: heldTurnTable },
  { name: "standings", open: heldTurnTable, move: (page) => page.getByTestId("score-pill").click({ force: true }) },
  { name: "round-won", open: roundWonTable, move: botMove, frames: ROUND_HELD },
  { name: "round-lost", open: roundLostTable, move: botMove, frames: ROUND_HELD },
  { name: "match-won", open: matchWonTable, move: botMove },
  // Gent's dimmed card backs round either way by 1 of 255, run to run: 0.0038 is the smallest threshold that allows it.
  { name: "match-lost", open: matchLostTable, move: playLowest(1), threshold: 0.0038 },
  { name: "match-lost-rated", open: matchLostRatedTable, move: playLowest(1), threshold: 0.0038 },
];

for (const { name, open, move, frames = SETTLE, threshold = 0 } of PICTURES) {
  test(name, async ({ page, baseURL }) => {
    test.setTimeout(3 * 60_000);
    await installVirtualClock(page, SEED);
    await open(page, baseURL!);
    await stepUntil(page, () => page.evaluate(() => ((globalThis as { murlanShadowBuilds?: number }).murlanShadowBuilds ?? 0) > 0), "the Skia felt's shadows");
    const felt = await stepFrames<string | undefined>(page, SETTLE, "window.murlanTrace.frames.at(-1)?.felt");
    expect(felt.at(-1), "the felt drawn").toBe("skia");
    if (move) {
      await move(page);
      await stepFrames(page, frames);
    }
    await page.waitForLoadState("networkidle");
    // Laid at random on every load, so no picture holds them.
    await page.addStyleTag({ content: UNLIT_AIR });
    await expect(page).toHaveScreenshot(`${name}.png`, { ...EXACT, threshold });
    if (name !== "rest") return;
    await page.addStyleTag({ content: FAINT_TINT });
    await expect(page, "the same picture under a clear overlay").toHaveScreenshot("rest.png", EXACT);
    await page.addStyleTag({ content: ":root { --tint: 0.02; }" });
    await expect(page, "the picture faintly tinted").not.toHaveScreenshot("rest.png", EXACT);
  });
}
