// tapTargets.spec.ts's sweep, after an online hand: minutes of bot play on their own, so in a
// file of their own the shard split can place them apart from the rest.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { createRoom, fillWithBotsAndStart, goToOnlineLobby } from "./helpers/online";
import { driveGameToCompletion } from "./helpers/bot";
import { settled } from "./helpers/settle";
import { sweepSizes } from "./helpers/tapTargets";
import { CARD_BACK_H, CARD_BACK_W } from "../../components/cardFaceModel";

// One size: an online match played out is minutes of bot play, and the board on
// the felt and the replay only exist after one.
test("no control is undersized after an online hand — phone landscape", async ({ page, baseURL }) => {
  test.setTimeout(8 * 60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 844, height: 390 });

  await openApp(page, baseURL!);
  await registerNewAccount(page, uniqueUsername("tapover"));
  await goToOnlineLobby(page);
  await createRoom(page, { playerCount: 2, gameMode: "free_for_all" });
  await page.getByRole("radio", { name: "Smazzata singola" }).first().click();
  await fillWithBotsAndStart(page);
  await driveGameToCompletion(page, {
    isFinished: (p) => p.getByTestId("btn-home").isVisible(),
  });
  await settled(page, 2500);
  await sweepSizes(page, "match over");

  await page.goto(`${baseURL!}/profile`);
  await settled(page, 2500);
  await sweepSizes(page, "profile, after a round");
  await page.goto(`${baseURL!}/history`);
  const replayRow = page.getByRole("button", { name: /^Guarda:/ }).first();
  await expect(replayRow).toBeVisible({ timeout: 15_000 });
  await settled(page, 2500);
  await sweepSizes(page, "history, after a round");

  await replayRow.click();
  await page.waitForURL(/replay/, { timeout: 15_000 });
  // With motion reduced it opens standing.
  await expect(page.getByRole("button", { name: "Riproduci" })).toBeVisible();
  await page.getByTestId("scrub-hit").press("Home");
  await settled(page, 2500);
  await expect(page.getByRole("button", { name: "Mossa successiva" })).toBeVisible();
  await page.getByRole("button", { name: "Mossa successiva" }).click();
  await settled(page, 1500);
  await expectTransportClear(page);
  await page.setViewportSize({ width: 667, height: 375 });
  await settled(page, 1500);
  await expectTransportClear(page);
  const scrub = await page.getByTestId("scrub-hit").boundingBox();
  expect(scrub, "the scrub bar is drawn").not.toBeNull();
  expect(scrub!.width, "the scrub bar at 667x375").toBeGreaterThanOrEqual(120);
  await expectScrubKeys(page, scrub!);
  await page.setViewportSize({ width: 844, height: 390 });
  await settled(page, 1500);
  await sweepSizes(page, "replay");
});

async function expectScrubKeys(page: Page, bar: { x: number; width: number }) {
  const scrub = page.getByTestId("scrub-hit");
  await scrub.focus();
  await expect(scrub).toHaveAttribute("aria-valuenow", "1");
  await page.keyboard.press("ArrowRight");
  await expect(scrub).toHaveAttribute("aria-valuenow", "2");
  const last = (await scrub.getAttribute("aria-valuemax"))!;
  for (const [key, now] of [["End", last], ["Home", "0"]]) {
    await page.keyboard.press(key);
    await expect(scrub).toHaveAttribute("aria-valuenow", now);
    const knob = (await page.getByTestId("scrub-thumb").boundingBox())!;
    expect(knob.x >= bar.x && knob.x + knob.width <= bar.x + bar.width, `the knob leaves the bar at ${now}`).toBe(true);
  }
  await scrub.click({ position: { x: bar.width - 1, y: 5 } });
  await expect(scrub).toHaveAttribute("aria-valuenow", last);
}

/** Of the card itself: the table's own cut leaves 0.73 of an upright one, and the row's arc and lean take some of it at its ends. */
const HAND_IN_SIGHT = 0.7;

async function expectTransportClear(page: Page) {
  const dock = await page.getByTestId("transport").boundingBox();
  expect(dock, "the replay transport is drawn").not.toBeNull();
  const boxes: [string, NonNullable<Awaited<ReturnType<ReturnType<Page["getByTestId"]>["boundingBox"]>>>][] = [];
  // A two-seat round draws only the top seat; a side seat that exists is checked too.
  const top = await page.getByTestId("top-seat").boundingBox();
  expect(top, "top-seat is drawn").not.toBeNull();
  boxes.push(["top-seat", top!]);
  for (const seat of ["side-seat-left", "side-seat-right"]) {
    if ((await page.getByTestId(seat).count()) === 0) continue;
    const box = await page.getByTestId(seat).boundingBox();
    expect(box, `${seat} is drawn`).not.toBeNull();
    boxes.push([seat, box!]);
  }
  const cards = page.getByTestId("pile-card");
  expect(await cards.count(), "a move is on the pile").toBeGreaterThan(0);
  for (let n = 0; n < (await cards.count()); n++) boxes.push([`pile card ${n}`, (await cards.nth(n).boundingBox())!]);
  const watched = page.getByTestId("hand-slot").getByTestId("card-box-back");
  expect(await watched.count(), "the watched hand is drawn").toBeGreaterThan(0);
  // The table ends where the bar begins, and cuts the hand there as the window's foot cuts it in play.
  const foot = await page.getByTestId("game-layer").evaluate((el) => (getComputedStyle(el).overflowY === "visible" ? Infinity : el.getBoundingClientRect().bottom));
  for (let n = 0; n < (await watched.count()); n++) {
    const card = (await watched.nth(n).boundingBox())!;
    const height = Math.min(card.height, Math.floor(foot - card.y));
    // Of the card, not of the blank stock it runs on in under the edge.
    const stock = await watched.nth(n).evaluate((el, aspect) => {
      const { offsetWidth: w, offsetHeight: h } = el as HTMLElement;
      return 1 - (w * aspect) / h;
    }, CARD_BACK_H(1) / CARD_BACK_W(1));
    const whole = card.height * (1 - stock);
    expect(height / whole, `how much of watched card ${n} is in sight`).toBeGreaterThan(HAND_IN_SIGHT);
    boxes.push([`watched card ${n}`, { ...card, height }]);
  }
  for (const [name, box] of boxes) {
    const apart = dock!.y >= box.y + box.height || dock!.y + dock!.height <= box.y || dock!.x >= box.x + box.width || dock!.x + dock!.width <= box.x;
    expect(apart, `the replay transport overlaps ${name}`).toBe(true);
  }
}
