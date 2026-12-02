// tests/e2e/look.spec.ts — the game's own approved look, as pictures (docs/adr/0022). A change that
// moves one re-records it (docs/agents/suites.md § The approved look) and the owner approves the new picture.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { botMove, heldTurnTable, matchLostTable, matchWonTable, playLowest, recorded, roundLostTable, roundWonTable, STAGE } from "./helpers/seededTables";
import { UNLIT_AIR } from "./helpers/tableTrace";
import { installVirtualClock, step, STEP_MS, stepUntil } from "./helpers/virtualClock";

const SEED = 1255;
const SETTLE_MS = 6000;

test.use({ viewport: STAGE, deviceScaleFactor: 1, reducedMotion: "reduce" });
test.skip(process.platform !== "linux", "the pictures are drawn on the CI runner; another system draws other pixels");

const PICTURES: { name: string; open: (page: Page, baseURL: string) => Promise<void>; move?: (page: Page) => Promise<unknown> }[] = [
  { name: "rest", open: heldTurnTable },
  { name: "standings", open: heldTurnTable, move: (page) => page.getByTestId("score-pill").click({ force: true }) },
  { name: "round-won", open: roundWonTable, move: botMove },
  { name: "round-lost", open: roundLostTable, move: playLowest(1) },
  { name: "match-won", open: matchWonTable, move: botMove },
  { name: "match-lost", open: matchLostTable, move: botMove },
];

const settle = async (page: Page) => {
  for (let t = 0; t < SETTLE_MS; t += 4 * STEP_MS) await step(page, 4 * STEP_MS);
};

for (const { name, open, move } of PICTURES) {
  test(name, async ({ page, baseURL }) => {
    test.setTimeout(5 * 60_000);
    const skia = page.waitForResponse((r) => r.url().includes("canvaskit-wasm@"));
    await installVirtualClock(page, SEED);
    await open(page, baseURL!);
    await skia;
    await stepUntil(page, async () => (await recorded(page, -1))[0]?.felt === "skia", "the Skia felt");
    if (move) {
      await settle(page);
      await move(page);
    }
    await settle(page);
    await page.waitForLoadState("networkidle");
    // Laid at random on every load, so no picture holds them.
    await page.addStyleTag({ content: UNLIT_AIR });
    await expect(page).toHaveScreenshot(`${name}.png`, { animations: "allow" });
  });
}
