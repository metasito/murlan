// tests/e2e/tableNotices.nightly.spec.ts — the table's notices fit, stay clear of their neighbours, appear and go.
import { test, expect } from "./fixtures";
import { STAGE } from "./helpers/seededTables";
import { appAt, appResumed, stage, type Rect, type Stage } from "./helpers/tableStage";
import { exchangeSave, offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { tap } from "./helpers/press";
import { captureStateById } from "../../lib/captureStates";
import { HAND_CARD_BOXES, HAND_SELECTED } from "./helpers/selectors.ts";
import { it as italian } from "../../locales/it";

/** Negative where the two overlap. */
const gap = (a: Rect, b: Rect) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));

/** The lobby's cap on a seat's name (`app/lobby.tsx`): an exchange between two bots names both. */
const LONGEST = ["Konstantinos", "Maximilianus"];
const SMALLEST = { name: "iPhone SE", width: 568, height: 320 };

/** Negative where some of it is off the screen. */
const onStage = (r: Rect, screen = STAGE) => Math.min(r.x, r.y, screen.width - r.x - r.w, screen.height - r.y - r.h);

const giocaSettled = (app: Stage) =>
  expect
    .poll(() => app.page.getByTestId("btn-gioca-box").evaluate((el) => getComputedStyle(el).transform), { message: "GIOCA's shake settled", intervals: [20] })
    .toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);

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
  const run = await label.evaluate((el) => {
    const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
    const linesOf = (from: number, to: number) => {
      const range = document.createRange();
      range.setStart(words, from);
      range.setEnd(words, to);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    };
    // The letters as drawn: a suit's own face brings a taller box than its sign, and the scroll height counts the box.
    const pen = document.createElement("canvas").getContext("2d")!;
    pen.font = getComputedStyle(el).font;
    const ink = pen.measureText(el.textContent ?? "");
    const inkH = ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent;
    return { text: el.textContent ?? "", inkH, lines: linesOf(0, words.nodeValue!.length), scroll: [el.scrollWidth, el.scrollHeight], client: [el.clientWidth, el.clientHeight] };
  });

  for (const name of LONGEST) expect.soft(run.text, "both seats are named").toContain(name);
  expect.soft(run.lines, `"${run.text}" is held to one line, all the cloth has for it`).toBe(1);
  expect.soft(run.scroll[0], `"${run.text}" needs ${run.scroll[0]} pt and has ${run.client[0]}: its tail is cut`).toBeLessThanOrEqual(run.client[0]);
  expect.soft(run.inkH, `"${run.text}": its letters are ${run.inkH} pt tall and have ${run.client[1]}`).toBeLessThanOrEqual(run.client[1]);

  const { boxes } = stage(page);
  const [note] = await boxes('[data-testid="exchange-pill-note"]');
  expect.soft(onStage(note, SMALLEST), `the note ${JSON.stringify(note)} on screen`).toBeGreaterThanOrEqual(0);
  const hand = await boxes(HAND_CARD_BOXES);
  expect(hand.length, "a hand to stand clear of").toBeGreaterThan(0);
  for (const card of hand) expect.soft(gap(note, card), `the note ${JSON.stringify(note)} off the hand's ${JSON.stringify(card)}`).toBeGreaterThanOrEqual(0);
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

/** The chosen four beats nothing: over a play GIOCA itself says what it takes. */
test("reject: a refused GIOCA says why on the key, whole and at full strength, and dims again", async ({ browser, baseURL }) => {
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
  const why = app.page.getByTestId("btn-gioca-sub");
  const strength = () => why.evaluate((el) => Number(getComputedStyle(el.parentElement!).opacity));
  await tap(app.page, app.page.locator(HAND_CARD_BOXES).first());
  await expect(app.page.locator(HAND_SELECTED)).toHaveCount(1);
  await expect(why).toHaveText(italian["gameTable.need.higher"]);
  const quiet = await strength();
  expect(quiet, "quiet until the key is pressed").toBeLessThan(1);
  await tap(app.page, app.page.getByTestId("btn-gioca"));
  await expect.poll(strength, { message: "the reason at full strength", intervals: [20], timeout: 30_000 }).toBe(1);
  await expect(why, "the reason stands").toHaveText(italian["gameTable.need.higher"]);
  await expect.poll(strength, { message: "the reason dimmed again", timeout: 5_000 }).toBe(quiet);
  await giocaSettled(app);

  // The scroll size is a whole number, so it is held to the box rounded up.
  const cut = await why.evaluate((el) => [el.scrollWidth - Math.ceil(el.getBoundingClientRect().width), el.scrollHeight - Math.ceil(el.getBoundingClientRect().height)]);
  expect.soft(Math.max(...cut), "the reason is whole").toBeLessThanOrEqual(0);
  const [words] = await app.boxes('[data-testid="btn-gioca-sub"]', true);
  const [key] = await app.boxes('[data-testid="btn-gioca"]');
  await app.close();
  expect.soft(words.x >= key.x && words.x + words.w <= key.x + key.w && words.y >= key.y && words.y + words.h <= key.y + key.h, `the reason ${JSON.stringify(words)} on its key ${JSON.stringify(key)}`).toBe(true);
  expect.soft(onStage(words), `the reason ${JSON.stringify(words)} on screen`).toBeGreaterThanOrEqual(0);
});

const REJECT = '[data-testid="notice-rejectFloat"]';

test("reject: PASSA refused to who leads says why on the bare cloth, whole on screen and clear of both keys, and it goes", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const app = await appResumed(browser, baseURL!, offlineSave({ seats: 4, holding: [["4_hearts", "5_hearts"], ["J_hearts"], ["7_clubs"], ["4_diamonds"]] }));
  await tap(app.page, app.page.getByTestId("btn-passa"));
  await expect
    .poll(async () => (await app.plate(REJECT))?.opacity, { message: "the reason risen and faded in", intervals: [20], timeout: 30_000 })
    .toBe(1);
  const [got] = await app.boxes(REJECT);
  await expect.poll(async () => (await app.plate(REJECT))?.opacity ?? 0, { message: "the reason gone", timeout: 5_000 }).toBe(0);
  const keys = await app.boxes('[data-testid="btn-gioca"], [data-testid="btn-passa"]');
  await app.close();

  expect(keys, "both keys are drawn").toHaveLength(2);
  for (const key of keys) expect.soft(gap(got, key), `the reason ${JSON.stringify(got)} off a key ${JSON.stringify(key)}`).toBeGreaterThanOrEqual(0);
  expect.soft(onStage(got), `the reason ${JSON.stringify(got)} on screen`).toBeGreaterThanOrEqual(0);
});
