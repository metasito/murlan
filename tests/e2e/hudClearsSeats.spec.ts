// The table's HUD: the round's podium stands on the cloth, a last card's badge clear of the seats (Impeccable
// F5, F13), and the standings hang from the score pill, short of the seats on either side. Only a browser
// can say it: `react-test-renderer` runs no flexbox.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeOnVirtualClock, resumeSaved } from "./helpers/offlineSeed";
import { playLowest } from "./helpers/seededTables";
import { HAND_CARD_BOXES } from "./helpers/selectors";
import { atRest } from "./helpers/settle";
import { installVirtualClock, STEP_MS, stepFrames, stepUntil } from "./helpers/virtualClock";
import { ROUND_STEPS, roundResultDealMs } from "../../lib/timeline/roundEnding";

type Box = { x: number; y: number; width: number; height: number };
const PHONES = [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
];
/** Layout rounds; a sub-pixel touch is not something anyone can see. */
const TOLERANCE = 1;
const SEATS = '[data-testid="top-seat"], [data-testid^="side-seat-"], [data-testid="seat-name"]';

const overlaps = (a: Box, b: Box) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > TOLERANCE &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > TOLERANCE;

/** `shown` leaves out what has given way: the top seat's name goes while the standings are open. */
async function boxes(page: Page, selector: string, shown = false): Promise<Box[]> {
  return page.locator(selector).evaluateAll((els, only) =>
    els
      .filter((el) => !only || el.checkVisibility({ opacityProperty: true }))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })),
    shown
  );
}

function inPlace(panel: Box, rest: Box, where: string) {
  expect(panel.width, `${where}: the standings never opened`).toBeGreaterThan(rest.width + 20);
  expect(panel.x + panel.width, `${where}: the standings run past the pill's right edge`).toBeLessThanOrEqual(rest.x + rest.width + TOLERANCE);
  expect(panel.x, `${where}: the standings part from the pill`).toBeLessThan(rest.x);
  expect(Math.abs(panel.y - rest.y), `${where}: the standings leave the pill's top`).toBeLessThanOrEqual(TOLERANCE);
}

async function clearOfSeats(page: Page, what: string, selector: string, where: string) {
  const [panel] = await boxes(page, selector);
  expect(panel, `${where}: ${what} is not laid out`).toBeTruthy();
  const seats = await boxes(page, SEATS, true);
  expect(seats.length, `${where}: no seats measured`).toBeGreaterThanOrEqual(5);
  const hit = seats.filter((s) => overlaps(panel, s));
  expect(hit, `${where}: ${what} at ${JSON.stringify(panel)} covers ${JSON.stringify(hit)}`).toEqual([]);
}

test("the open standings hang from the closed pill's top, clear of every seat — 844, 667 and 1180", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, hand: 8, scores: { player_0: 3, player_1: 2, player_2: 1 } }), { holdTurn: true });
  for (const vp of [...PHONES, { width: 1180, height: 820 }]) {
    await page.setViewportSize(vp);
    await atRest(page, '[data-testid="game-table"]');
    const [rest] = await boxes(page, '[data-testid="score-pill-plate"]');
    await page.getByTestId("score-pill").click();
    await atRest(page, '[data-testid="score-pill-plate"]');
    const [panel] = await boxes(page, '[data-testid="score-pill-plate"]');
    await clearOfSeats(page, "the standings", '[data-testid="score-pill-plate"]', `${vp.width}×${vp.height}`);
    inPlace(panel, rest, `${vp.width}×${vp.height}`);
    if (vp.width === 1180) {
      await page.setViewportSize(PHONES[1]);
      await atRest(page, '[data-testid="score-pill-plate"]');
      await page.setViewportSize(vp);
      await expect
        .poll(async () => Math.abs((await boxes(page, '[data-testid="score-pill-plate"]'))[0].width - panel.width), "the open standings' width after the window left and came back")
        .toBeLessThanOrEqual(TOLERANCE);
    }
    await page.getByTestId("score-pill").click();
    await atRest(page, '[data-testid="score-pill-plate"]');
  }
});

const ENDINGS = [
  // The viewer's only card, a 2, goes out first; the bots run theirs out behind it.
  { outcome: "win", turn: 0, holding: [["2_hearts"], ["3_clubs", "4_clubs", "6_hearts"], ["A_hearts"], ["K_hearts"]], trophy: 1 },
  // Every bot's last card beats the one before, so the round is over before the viewer's turn.
  { outcome: "loss", turn: 3, holding: [["4_diamonds", "8_diamonds", "10_hearts", "Q_diamonds"], ["2_hearts"], ["A_hearts"], ["K_clubs"]], trophy: 0 },
];
const ENDING_SIZES = [{ width: 874, height: 402 }, ...PHONES.slice(1), { width: 1180, height: 820 }];
const SEED = 1255;
/** From the result showing to everybody standing with their medal and points, and what a resize then gets of the clock: together inside the result's hold, which deals the next round. */
const PAID_OUT = Math.ceil((ROUND_STEPS.close - ROUND_STEPS.open) / STEP_MS);
const RELAID = 20;
if ((PAID_OUT + ENDING_SIZES.length * RELAID) * STEP_MS > roundResultDealMs(false) / 2) throw new Error("the ending's frames near the next deal");

/** The table laid out again at `vp`, the clock held but for `RELAID` frames: a `ResizeObserver` reports in real time, the styles it moves only on a frame. */
async function resizeTo(page: Page, vp: { width: number; height: number }) {
  await page.setViewportSize(vp);
  await atRest(page, '[data-testid="game-table"]');
  await stepFrames(page, RELAID);
  await atRest(page, '[data-testid="game-table"]');
}

/** Every frame of the ending: what the result, as drawn, came to touch. */
function watchEnding(page: Page) {
  return page.addInitScript(() => {
    const w = window as unknown as { __seen: { hits: string[]; plates: number; notes: number } };
    w.__seen = { hits: [], plates: 0, notes: 0 };
    const shown = (sel: string) =>
      [...document.querySelectorAll(sel)].filter((el) => {
        for (let up: Element | null = el; up; up = up.parentElement) {
          const s = getComputedStyle(up);
          if (Number(s.opacity) < 0.05 || s.display === "none") return false;
        }
        return el.getBoundingClientRect().width > 0;
      }).map((el) => el.getBoundingClientRect());
    const touch = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const step = () => {
      const [note] = shown('[data-testid="notice-roundResult"]');
      const [panel] = shown('[data-testid="score-pill-plate"]');
      const plates = shown('[data-testid="podium-plate"], [data-testid="podium-mine"]');
      if (note) {
        w.__seen.notes++;
        w.__seen.plates += plates.length;
        for (const [name, b] of [["panel", panel], ...plates.map((p) => ["plate", p] as const)] as const) {
          if (b && touch(note, b)) w.__seen.hits.push(`note/${name} ${JSON.stringify([note, b])}`);
        }
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

for (const { outcome, turn, holding, trophy } of ENDINGS) {
  test(`a round's ${outcome}: the players stand on the cloth with their medals and points, clear of one another, the score and the result`, async ({ page, baseURL }) => {
    test.setTimeout(3 * 60_000);
    await page.setViewportSize(ENDING_SIZES[0]);
    await installVirtualClock(page, SEED);
    await watchEnding(page);
    await resumeOnVirtualClock(page, baseURL!, offlineSave({ seats: 4, length: "match", turn, holding }), undefined, {});
    await stepUntil(page, () => page.getByTestId("score-pill-plate").isVisible(), "the table", { chunkMs: STEP_MS });
    const result = page.getByTestId("notice-roundResult");
    if (outcome === "win") {
      await stepUntil(page, () => page.locator(HAND_CARD_BOXES).first().isVisible(), "the hand");
      await playLowest(1)(page);
    }
    await stepUntil(page, () => result.isVisible(), "the round's result", { chunkMs: STEP_MS });
    await stepFrames(page, PAID_OUT);
    await expect(page.getByTestId("round-result-trophy")).toHaveCount(trophy);
    await expect(page.getByTestId("podium-medal")).toHaveCount(4 - trophy);
    const seen = await page.evaluate(() => (window as unknown as { __seen: { hits: string[]; plates: number; notes: number } }).__seen);
    expect(seen.notes, "the result was never sampled").toBeGreaterThan(0);
    expect(seen.plates, "no player's points were drawn beside the result").toBeGreaterThan(0);
    expect([...new Set(seen.hits)].slice(0, 5)).toEqual([]);
    for (const vp of ENDING_SIZES) {
      const where = `${vp.width}×${vp.height}`;
      await resizeTo(page, vp);
      const [cloth] = await boxes(page, '[data-testid="table-cloth"]');
      const frames = await boxes(page, '[data-testid="podium-portrait"]');
      const plates = await boxes(page, '[data-testid="podium-plate"], [data-testid="podium-mine"]');
      const [note] = await boxes(page, '[data-testid="notice-roundResult"]');
      const [score] = await boxes(page, '[data-testid="score-pill-plate"]');
      expect([frames.length, plates.length, note && score && cloth ? 1 : 0], `${where}: not everything is laid out`).toEqual([4, 4, 1]);
      const standing = [...frames, ...plates, note];
      for (const one of standing) {
        const inside = one.x >= cloth.x && one.x + one.width <= cloth.x + cloth.width && one.y >= cloth.y && one.y + one.height <= vp.height + TOLERANCE;
        expect(inside, `${where}: ${JSON.stringify(one)} leaves the cloth ${JSON.stringify(cloth)}`).toBe(true);
        expect(overlaps(one, score), `${where}: ${JSON.stringify(one)} reaches the score`).toBe(false);
        expect(standing.filter((other) => other !== one && overlaps(one, other)), `${where}: ${JSON.stringify(one)} covers another`).toEqual([]);
      }
      const [first, ...rest] = frames.map((f) => f.width);
      for (const w of rest) expect(first / w, `${where}: the winner's frame over the others'`).toBeCloseTo(1.3, 1);
    }
  });
}

test("a last card's badge stands beside the seat's name, clear of it and of the medal", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await page.setViewportSize(PHONES[0]);
  const holding = [["3_hearts", "4_hearts", "6_clubs", "8_spades", "9_hearts"], ["10_clubs"], ["J_diamonds"], ["Q_clubs"]];
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, holding }), { holdTurn: true });
  await atRest(page, '[data-testid="game-table"]');
  const badges = await boxes(page, '[data-testid="seat-card-count"]');
  expect(await page.getByTestId("seat-card-count").allTextContents()).toEqual(["1", "1", "1"]);
  const others = [...(await boxes(page, '[data-testid="seat-name"]')), ...(await boxes(page, '[data-testid="seat-disc"]'))];
  expect(others).toHaveLength(6);
  for (const badge of badges) expect(others.filter((b) => overlaps(b, badge)), `the badge ${JSON.stringify(badge)} covers a name or a medal`).toEqual([]);
});
