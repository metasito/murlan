// tests/e2e/tableNotices.nightly.spec.ts — the table's notices fit, stay clear of their neighbours, appear and go.
import { test, expect } from "./fixtures";
import { STAGE } from "./helpers/seededTables";
import { appAt, appResumed, type Rect } from "./helpers/tableStage";
import { exchangeSave, offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { tap } from "./helpers/press";
import { captureStateById } from "../../lib/captureStates";
import { HAND_CARD_BOXES, HAND_SELECTED } from "./helpers/selectors.ts";

/** Negative where the two overlap. */
const gap = (a: Rect, b: Rect) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));

/** The lobby's cap on a seat's name (`app/lobby.tsx`): an exchange between two bots names both. */
const LONGEST = ["Konstantinos", "Maximilianus"];
const SMALLEST = { name: "iPhone SE", width: 568, height: 320 };

const exchangeBetweenBots = () =>
  exchangeSave({
    seats: 3,
    names: ["Ana", ...LONGEST],
    winner: 1,
    loser: 2,
    cardFromLoser: "2_spades",
    holding: [["5_hearts", "K_spades"], ["2_spades", "6_diamonds", "K_diamonds"], ["7_clubs", "8_clubs"]],
  });

test(`exchange note: two of the longest names stay whole on one line — ${SMALLEST.name}`, async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SMALLEST);
  await resumeSaved(page, baseURL!, exchangeBetweenBots());
  const label = page.getByTestId("exchange-pill-note");
  await expect(label, "the last-played pill names the announced").toBeVisible({ timeout: 30_000 });
  const run = await label.evaluate((el) => ({ text: el.textContent ?? "", scroll: el.scrollWidth, client: el.clientWidth, wraps: getComputedStyle(el).whiteSpace }));

  for (const name of LONGEST) expect.soft(run.text, "both seats are named").toContain(name);
  expect.soft(run.wraps, "the note is held to one line").toBe("nowrap");
  expect.soft(run.scroll, `"${run.text}" needs ${run.scroll} pt and has ${run.client}: its tail is cut`).toBeLessThanOrEqual(run.client);
});

const FLOAT = '[data-testid="notice-passFloat"]';

/** Seat 1 has played, and the turn runs down to you. */
const seatOneLedYouAnswer = () =>
  offlineSave({
    seats: 4,
    holding: [["5_hearts", "K_spades"], ["J_hearts"], ["7_clubs"], ["4_diamonds"]],
    pile: { cards: ["9_spades"], by: 1 },
  });

test("float: the viewer's own pass rises, shows and goes", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const app = await appResumed(browser, baseURL!, seatOneLedYouAnswer());
  await tap(app.page, app.page.getByTestId("btn-passa"));
  await expect
    .poll(async () => (await app.plate(FLOAT))?.opacity, { message: "the float risen and faded in", intervals: [20], timeout: 30_000 })
    .toBe(1);
  await expect.poll(async () => (await app.plate(FLOAT))?.opacity ?? 0, { message: "the float gone", timeout: 5_000 }).toBe(0);
  await app.close();
});

const MARK = '[data-testid="notice-passed"]';
test("PASSO: another seat's pass shows its mark, clear of that seat's disc", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const app = await appAt(browser, baseURL!, captureStateById("passed")!);
  await expect
    .poll(() => app.page.evaluate((sel) => [...document.querySelectorAll(sel)].map((el) => getComputedStyle(el).opacity), MARK), {
      message: "two marks, each risen and faded in",
      timeout: 30_000,
    })
    .toEqual(["1", "1"]);
  for (const seat of ["top-seat", "side-seat-right"]) {
    const [disc] = await app.boxes(`[data-testid="${seat}"] [data-testid="seat-ring"]`);
    const [mark] = await app.boxes(`[data-testid="${seat}"] ${MARK}`);
    expect.soft(gap(mark, disc), `${seat}'s mark ${JSON.stringify(mark)} off its disc ${JSON.stringify(disc)}`).toBeGreaterThanOrEqual(0);
  }
  await app.close();
});

const REJECT = '[data-testid="notice-rejectFloat"]';

test("reject: a refused GIOCA says why, whole on screen and clear of both keys, and it goes", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const app = await appResumed(
    browser,
    baseURL!,
    offlineSave({
      seats: 4,
      holding: [["4_hearts", "5_hearts"], ["J_hearts"], ["7_clubs"], ["4_diamonds"]],
      pile: { cards: ["9_spades"], by: 1 },
    })
  );
  await tap(app.page, app.page.locator(HAND_CARD_BOXES).first());
  await expect(app.page.locator(HAND_SELECTED)).toHaveCount(1);
  await tap(app.page, app.page.getByTestId("btn-gioca"));
  await expect
    .poll(async () => (await app.plate(REJECT))?.opacity, { message: "the reason risen and faded in", intervals: [20], timeout: 30_000 })
    .toBe(1);
  await expect
    .poll(() => app.page.getByTestId("btn-gioca-box").evaluate((el) => getComputedStyle(el).transform), { message: "GIOCA's shake settled", intervals: [20] })
    .toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  const [got] = await app.boxes(REJECT);
  const keys = await app.boxes('[data-testid="btn-gioca"], [data-testid="btn-passa"]');
  await expect.poll(async () => (await app.plate(REJECT))?.opacity ?? 0, { message: "the reason gone", timeout: 5_000 }).toBe(0);
  await app.close();

  expect(keys, "both keys are drawn").toHaveLength(2);
  for (const key of keys) expect.soft(gap(got, key), `the reason ${JSON.stringify(got)} off a key ${JSON.stringify(key)}`).toBeGreaterThanOrEqual(0);
  expect.soft(Math.min(got.x, got.y, STAGE.width - got.x - got.w, STAGE.height - got.y - got.h), `the reason ${JSON.stringify(got)} on screen`).toBeGreaterThanOrEqual(0);
});
