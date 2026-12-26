// tests/e2e/startAnnouncement.spec.ts — the announcement of who opens the
// round holds the table until it has been read, with the light on the seat it names
// (#817).
//
// Whether a layer actually covers a control is a hit-test — `document.elementFromPoint` at the
// button's own centre — and `react-test-renderer` runs no layout, so it has no
// point to test.
//
// tests/native/startAnnouncement.test.tsx pins that the announcement cannot outlive the turn it names.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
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

/** Whether the gate is what a finger would land on at this control's own centre. */
async function coveredByGate(page: Page, testId: string): Promise<boolean> {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) throw new Error(`no ${id} on the table`);
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return top?.closest('[data-testid="start-reason-gate"]') !== null && top !== null;
  }, testId);
}

/** What is lit: the light under the viewer's hand and the one that goes round the other seats. */
const lights = (page: Page) =>
  Promise.all(["hand-light", "turn-light"].map((id) => page.getByTestId(id).evaluate((el) => Number(getComputedStyle(el).opacity))));

test("the opening announcement holds the table, and the light is on the seat it names", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(VIEWPORT);
  await resumeSaved(page, baseURL!, openingSave());

  const gate = page.locator('[data-testid="start-reason-gate"]');
  await expect(gate).toBeVisible({ timeout: 15_000 });

  // Nothing the player could act with is reachable: both the play button and
  // the cards in hand answer to the gate rather than to themselves.
  expect(await coveredByGate(page, "btn-gioca"), "GIOCA is still tappable through the gate").toBe(
    true
  );
  expect(await coveredByGate(page, "card-box"), "a hand card is still tappable through it").toBe(
    true
  );

  await expect.poll(() => lights(page), { message: "the light is not under the hand that opens" }).toEqual([1, 0]);

  // One tap clears it — and is spent doing exactly that.
  await gate.click();
  await expect(gate).toHaveCount(0, { timeout: 15_000 });
  expect(await coveredByGate(page, "btn-gioca"), "GIOCA is still covered after the gate left").toBe(
    false
  );

  await expect.poll(() => lights(page), { message: "the light left the seat on move with the gate" }).toEqual([1, 0]);
});
