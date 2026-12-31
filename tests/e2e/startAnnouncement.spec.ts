// tests/e2e/startAnnouncement.spec.ts — the announcement of who opens the
// round stands until it has been read or the table is touched, with the light on the seat it names
// (#817), and takes nothing from the touch.
//
// Whether a layer covers a control is a hit-test, and `react-test-renderer` runs no layout, so it
// has no point to test.
//
// tests/native/startAnnouncement.test.tsx pins that the announcement cannot outlive the turn it names.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { tap } from "./helpers/press";
import { RANK_SLOTS } from "../../lib/game/gameEngine";

const VIEWPORT = { width: 874, height: 402 };

/** A round just dealt, opened by the viewer's own seat because it lost the last round. */
const openingSave = () =>
  offlineSave({
    seats: 2,
    holding: [["5_hearts", "K_spades"], ["J_hearts", "Q_diamonds"]],
    state: {
      startReason: { type: "lost_round", playerIdx: 0 },
      // Nothing played yet — the round the `startReason` describes is still at
      // its opening, which is the whole condition for announcing it.
      playedRanks: Array.from({ length: RANK_SLOTS }, () => 0),
    },
  });

/** What is lit: the light under the viewer's hand and the one that goes round the other seats. */
const lights = (page: Page) =>
  Promise.all(["hand-light", "turn-light"].map((id) => page.getByTestId(id).evaluate((el) => Number(getComputedStyle(el).opacity))));

test("the opening announcement lets the first tap through, and the light is on the seat it names", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(VIEWPORT);
  await resumeSaved(page, baseURL!, openingSave());

  const gate = page.locator('[data-testid="start-reason-gate"]');
  await expect(gate).toBeVisible({ timeout: 15_000 });

  await expect.poll(() => lights(page), { message: "the light is not under the hand that opens" }).toEqual([1, 0]);

  // One tap clears it, and chooses the card it lands on.
  await tap(page, page.getByTestId("card-box").first());
  await expect(gate).toHaveCount(0);
  await expect(page.getByTestId("hand-slot").getByRole("button", { pressed: true })).toHaveCount(1);

  await expect.poll(() => lights(page), { message: "the light left the seat on move with the gate" }).toEqual([1, 0]);
});
