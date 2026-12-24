// tests/e2e/tableNotices.nightly.spec.ts — the table's notices fit, stay clear of their neighbours, appear and go.
import { test, expect } from "./fixtures";
import { appAt, appResumed, type PlatePaint, type Rect, type Stage } from "./helpers/tableStage";
import { exchangeSave, offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { tap } from "./helpers/press";
import { captureGameState, captureStateById, seatedSituation, type CaptureState } from "../../lib/captureStates";
import { CARD_H, HAND_SCALE, tableScale } from "../../components/cardFaceModel";
import { handVisibleH } from "../../components/seatLayout";
import type { Card } from "../../lib/game/gameEngine";
import { HAND_CARD_BOXES, HAND_SELECTED } from "./helpers/selectors.ts";

const ONE_PT = 1;
const HALF_PT = 0.5;
const TURN = '[data-testid="notice-turn"]';
const STAGES = [
  { name: "iPhone 16 Pro", width: 874, height: 402 },
  { name: "iPhone SE", width: 568, height: 320 },
];

/** Your turn over a pile, so the clock runs. */
const LIT_WITH_COUNT: CaptureState = {
  ...captureStateById("lamp-bottom")!,
  id: "lamp-bottom-pile",
  situation: seatedSituation("lamp-bottom-pile", 4, 0, { by: 3, cards: "K_hearts K_diamonds" }),
};

const shown = async (stage: Stage, selector: string, run?: string): Promise<PlatePaint> => {
  await expect.poll(async () => (await stage.plate(selector))?.opacity, { message: `${selector} fully shown`, timeout: 30_000 }).toBe(1);
  return (await stage.plate(selector, run))!;
};

/** The plate's glow now and after each wait. */
const glowsOver = async (stage: Stage, selector: string, waits: number[]) => {
  const glows = [(await stage.plate(selector))!.glow];
  for (const wait of waits) {
    // fixed wait on purpose: the glow sampled at uneven instants, so no loop's period divides them all
    await stage.page.waitForTimeout(wait);
    glows.push((await stage.plate(selector))!.glow);
  }
  return glows;
};

/** Negative where the two overlap. */
const gap = (a: Rect, b: Rect) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));

test("turn, lit: the glow is a static shadow", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const app = await appAt(browser, baseURL!, LIT_WITH_COUNT);
  const first = await shown(app, TURN);
  const glows = await glowsOver(app, TURN, [130, 240, 240, 280]);
  await app.close();
  expect(first.glow, "a lit pill glows").not.toBeNull();
  expect(glows, "the glow at 0, 130, 370, 610 and 890 ms").toEqual(glows.map(() => first.glow));
});

/** The lobby's cap on a seat's name (`app/lobby.tsx`): an exchange between two bots names both. */
const LONGEST = ["Konstantinos", "Maximilianus"];
const SMALLEST = STAGES[STAGES.length - 1];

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

for (const phone of STAGES) {
  test(`turn fits its band: a bot on move, in it-IT, clear of every neighbour — ${phone.name}`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const onMove = captureStateById("lamp-left")!;
    const app = await appAt(browser, baseURL!, onMove, phone);
    await expect(app.page.getByTestId("game-hud-stack")).toContainText(`Turno di ${captureGameState(onMove).players[onMove.turn].name}`);
    const pill = (await shown(app, TURN)).box;
    const named = { hudCombo: '[data-testid="notice-hudCombo"]', score: '[data-testid="score-pill"]', name: '[data-testid="seat-name"]', ring: '[data-testid="seat-ring"]' };
    const neighbours = (
      await Promise.all(Object.entries(named).map(async ([what, s]) => (await app.boxes(s, what === "name")).map((b) => ({ what, b }))))
    ).flat();
    const clipped = await app.page.evaluate(
      (sel) => [...document.querySelector(sel)!.querySelectorAll("*")].some((n) => n.scrollWidth > n.clientWidth + 1),
      TURN
    );
    await app.close();

    expect(new Set(neighbours.map((n) => n.what)), "every kind of neighbour is on the table").toEqual(new Set(Object.keys(named)));
    const nearest = neighbours.map((n) => ({ ...n, gap: gap(pill, n.b) })).sort((a, b) => a.gap - b.gap)[0];
    expect(nearest.gap, `the pill ${JSON.stringify(pill)} is ${nearest.gap.toFixed(1)} pt from a ${nearest.what} ${JSON.stringify(nearest.b)}`).toBeGreaterThan(0);
    expect(clipped, "the label is cut short").toBe(false);
  });
}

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

const DESIGN = { width: 874, height: 402 };
const FONT_SCALE = 1.2;

const card = (rank: string, suit: string) => ({ id: `${rank}_${suit}`, rank, suit, isJoker: false });

function openingWithStartCard() {
  const three = card("3", "clubs") as Card;
  return offlineSave({
    seats: 2,
    names: ["Ana", "Besnik"],
    personalities: [undefined, "luan"],
    holding: [["3_clubs", "5_hearts", "K_spades"], ["J_hearts", "Q_diamonds"]],
    fresh: true,
    state: {
      openingCard: three,
      startReason: { type: "start_card", card: three, playerIdx: 0 },
    },
  });
}

test("panel: who starts keeps its width, grows with its words and clips none of them at 1.2x", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });

  await page.setViewportSize(DESIGN);
  await resumeSaved(page, baseURL!, openingWithStartCard());
  const plate = page.getByTestId("notice-whoStarts");
  await expect(plate).toBeVisible({ timeout: 15_000 });

  const scaled = await page.evaluate((factor) => {
    const plateEl = document.querySelector('[data-testid="notice-whoStarts"]') as HTMLElement;
    const before = plateEl.getBoundingClientRect();
    const texts = [...plateEl.querySelectorAll<HTMLElement>("*")].filter((el) =>
      [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
    );
    for (const el of texts) el.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * factor}px`;
    const after = plateEl.getBoundingClientRect();
    const clipped = texts
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.right > after.right + 0.5 || r.bottom > after.bottom + 0.5 || el.scrollWidth > el.clientWidth + 1;
      })
      .map((el) => el.textContent);
    const tile = plateEl.querySelector('[data-testid="notice-tile"]')!.getBoundingClientRect();
    const rank = texts.find((el) => el.closest('[data-testid="notice-tile"]'))!;
    const range = document.createRange();
    range.selectNodeContents(rank);
    const ink = range.getBoundingClientRect();
    const tileHolds = ink.left >= tile.left - 0.5 && ink.right <= tile.right + 0.5 && ink.top >= tile.top - 0.5 && ink.bottom <= tile.bottom + 0.5;
    return { widthBefore: before.width, widthAfter: after.width, grew: after.height > before.height, texts: texts.length, clipped, tileHolds };
  }, FONT_SCALE);
  expect(scaled.texts, "the panel has no words to scale").toBeGreaterThan(1);
  expect(scaled.widthAfter).toBeCloseTo(scaled.widthBefore, 1);
  expect(scaled.grew, "at 1.2x the panel did not grow with its words").toBe(true);
  expect(scaled.clipped, "at 1.2x these run past the panel").toEqual([]);
  expect(scaled.tileHolds, "at 1.2x the start card's rank runs past its tile").toBe(true);
});

const REJECT = '[data-testid="notice-rejectFloat"]';
const WAITING = '[data-testid="notice-waitingOthers"]';

test("reject: a refused GIOCA floats its reason above GIOCA, on its right edge, and it goes", async ({ browser, baseURL }) => {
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
  const [gioca] = await app.boxes('[data-testid="btn-gioca"]');
  await expect.poll(async () => (await app.plate(REJECT))?.opacity ?? 0, { message: "the reason gone", timeout: 5_000 }).toBe(0);
  await app.close();

  expect.soft(Math.abs(gioca.x + gioca.w - (got.x + got.w)), "the right edge off GIOCA's").toBeLessThanOrEqual(ONE_PT);
  expect.soft(gioca.y - (got.y + got.h), "the gap over GIOCA").toBeGreaterThan(0);
});

test("waiting: a seat gone out waits on a pill over the hand's row, centred on it", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const save = offlineSave({
    seats: 4,
    turn: 1,
    holding: [[], ["J_hearts", "Q_hearts"], ["7_clubs"], ["4_diamonds"]],
    state: { finishingOrder: ["player_0"] },
  });
  save.gameState.players[0].finishPosition = 1;
  const app = await appResumed(browser, baseURL!, save);
  await expect.poll(async () => (await app.plate(WAITING))?.opacity, { message: "the line shown", timeout: 30_000 }).toBe(1);
  const [got] = await app.boxes(WAITING);
  const [zone] = await app.boxes('[data-testid="hand-zone"]');
  await app.close();

  const row = zone.y + zone.h - handVisibleH(CARD_H(tableScale(DESIGN) * HAND_SCALE)) / 2;
  expect.soft(Math.abs(got.x + got.w / 2 - (zone.x + zone.w / 2)), "the pill's centre off the row's").toBeLessThanOrEqual(ONE_PT);
  expect.soft(Math.abs(got.y + got.h / 2 - row), "the pill's middle off the row's").toBeLessThanOrEqual(HALF_PT);
});

const LAST_BADGE = '[data-testid="top-seat"] [data-testid="seat-card-count"]';
test("last card: the seat down to one card wears a badge whose glow is static", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const app = await appAt(browser, baseURL!, captureStateById("counts-2-1-2")!);
  await expect(app.page.locator(LAST_BADGE), "the top seat's badge").toHaveText("1", { timeout: 30_000 });
  const got = (await app.plate(LAST_BADGE))!;
  const glows = await glowsOver(app, LAST_BADGE, [130, 240, 280]);
  await app.close();

  expect(got.glow, "the last card's badge glows").not.toBeNull();
  expect(glows, "the glow at 0, 130, 370 and 650 ms").toEqual(glows.map(() => got.glow));
});
