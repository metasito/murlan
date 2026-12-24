// The table's HUD: the round's result and a last card's badge stand clear of the seats (Impeccable
// F5, F13), and the standings grow out of the score pill, short of the turn chip. Only a browser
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

async function boxes(page: Page, selector: string): Promise<Box[]> {
  return page.locator(selector).evaluateAll((els) =>
    els
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }))
  );
}

function inPlace(panel: Box, rest: Box, where: string) {
  expect(panel.width, `${where}: the standings never opened`).toBeGreaterThan(rest.width + 20);
  expect(Math.abs(panel.x + panel.width - rest.x - rest.width), `${where}: the standings leave the pill's right edge`).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(panel.y - rest.y), `${where}: the standings leave the pill's top`).toBeLessThanOrEqual(TOLERANCE);
}

async function clearOfSeats(page: Page, what: string, selector: string, where: string) {
  const [panel] = await boxes(page, selector);
  expect(panel, `${where}: ${what} is not laid out`).toBeTruthy();
  const seats = await boxes(page, SEATS);
  expect(seats.length, `${where}: no seats measured`).toBeGreaterThanOrEqual(6);
  const hit = seats.filter((s) => overlaps(panel, s));
  expect(hit, `${where}: ${what} at ${JSON.stringify(panel)} covers ${JSON.stringify(hit)}`).toEqual([]);
}

test("the open standings keep the closed pill's right edge and top, and stop short of the top seat's name — 844, 667 and 1180", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, hand: 8, scores: { player_0: 3, player_1: 2, player_2: 1 } }), { holdTurn: true });
  for (const vp of [...PHONES, { width: 1180, height: 820 }]) {
    await page.setViewportSize(vp);
    await atRest(page, '[data-testid="game-table"]');
    const [rest] = await boxes(page, '[data-testid="score-pill-plate"]');
    await page.getByTestId("score-pill").click();
    await atRest(page, '[data-testid="score-pill-plate"]');
    const [panel] = await boxes(page, '[data-testid="score-pill-plate"]');
    const [chip] = await boxes(page, '[data-testid="notice-turn"]');
    expect(panel.x, `${vp.width}×${vp.height}: the standings reach the turn chip`).toBeGreaterThan(chip.x + chip.width);
    const [name] = await boxes(page, '[data-testid="top-seat"] [data-testid="seat-name"]');
    expect(panel.x, `${vp.width}×${vp.height}: the standings reach the top seat's name`).toBeGreaterThan(name.x + name.width);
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
  { outcome: "win", turn: 0, holding: [["2_hearts"], ["3_clubs", "4_clubs", "6_hearts"], ["A_hearts"], ["K_hearts"]], medals: 2, trophy: 1 },
  // Every bot's last card beats the one before, so the round is over before the viewer's turn.
  { outcome: "loss", turn: 3, holding: [["4_diamonds", "8_diamonds", "10_hearts", "Q_diamonds"], ["2_hearts"], ["A_hearts"], ["K_clubs"]], medals: 3, trophy: 0 },
];
const ENDING_SIZES = [{ width: 874, height: 402 }, ...PHONES.slice(1), { width: 1180, height: 820 }];
const SEED = 1255;
/** From the result showing to its standings open and re-ranked, and what a resize then gets of the clock: together inside the result's hold, which deals the next round. */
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

/** Every frame of the ending: what the result or the standings, as drawn, came to touch. */
function watchEnding(page: Page) {
  return page.addInitScript(() => {
    const w = window as unknown as { __seen: { hits: string[]; piles: number; notes: number } };
    w.__seen = { hits: [], piles: 0, notes: 0 };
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
      const piles = shown('[data-testid="pile-area"] [data-testid="pile-card"]');
      const [chip] = shown('[data-testid="notice-turn"]');
      const [panel] = shown('[data-testid="score-pill-plate"]');
      if (note) {
        w.__seen.notes++;
        w.__seen.piles += piles.length;
        for (const [name, a, b] of [["note/chip", note, chip], ["note/panel", note, panel], ["panel/chip", panel, chip], ...piles.map((p) => ["note/pile", note, p] as const)] as const) {
          if (a && b && touch(a, b)) w.__seen.hits.push(`${name} ${JSON.stringify([a, b])}`);
        }
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

for (const { outcome, turn, holding, medals, trophy } of ENDINGS) {
  test(`a round's ${outcome}: the result, the standings, the medals, the pile and the turn chip stay clear of one another`, async ({ page, baseURL }) => {
    test.setTimeout(3 * 60_000);
    await page.setViewportSize(ENDING_SIZES[0]);
    await installVirtualClock(page, SEED);
    await watchEnding(page);
    await resumeOnVirtualClock(page, baseURL!, offlineSave({ seats: 4, length: "match", turn, holding }), undefined, {});
    const plate = page.getByTestId("score-pill-plate");
    await stepUntil(page, () => plate.isVisible(), "the table", { chunkMs: STEP_MS });
    const [rest] = await boxes(page, '[data-testid="score-pill-plate"]');
    const result = page.getByTestId("notice-roundResult");
    if (outcome === "win") {
      await stepUntil(page, () => page.locator(HAND_CARD_BOXES).first().isVisible(), "the hand");
      await playLowest(1)(page);
    }
    await stepUntil(page, () => result.isVisible(), "the round's result", { chunkMs: STEP_MS });
    await stepFrames(page, PAID_OUT);
    await expect(page.getByTestId("seat-medal")).toHaveCount(medals);
    await expect(page.getByTestId("round-result-trophy")).toHaveCount(trophy);
    inPlace((await boxes(page, '[data-testid="score-pill-plate"]'))[0], rest, `${outcome} at ${ENDING_SIZES[0].width}`);
    const seen = await page.evaluate(() => (window as unknown as { __seen: { hits: string[]; piles: number; notes: number } }).__seen);
    expect(seen.notes, "the result was never sampled").toBeGreaterThan(0);
    expect(seen.piles, "the pile was never drawn beside the result").toBeGreaterThan(0);
    expect([...new Set(seen.hits)].slice(0, 5)).toEqual([]);
    for (const vp of ENDING_SIZES) {
      const where = `${vp.width}×${vp.height}`;
      await resizeTo(page, vp);
      await clearOfSeats(page, "the round's result", '[data-testid="notice-roundResult"]', where);
      const [panel] = await boxes(page, '[data-testid="score-pill-plate"]');
      const [chip] = await boxes(page, '[data-testid="notice-turn"]');
      const struck = await boxes(page, '[data-testid="seat-medal"]');
      const names = await boxes(page, '[data-testid="seat-name"]');
      expect([panel, chip].every(Boolean) && struck.length === medals && names.length === 3, `${where}: not everything is laid out`).toBe(true);
      expect(panel.x, `${where}: the standings reach the turn chip`).toBeGreaterThan(chip.x + chip.width);
      expect(struck.filter((m) => names.some((b) => overlaps(m, b))), `${where}: a medal covers a name`).toEqual([]);
      const [rule] = await page.getByTestId("score-pill-rule").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom));
      const tops = await boxes(page, '[data-testid="score-pill-row"]');
      expect(tops.length, `${where}: the standings' rows`).toBe(4);
      expect(rule, `${where}: the header's rule cuts the first row`).toBeLessThanOrEqual(Math.min(...tops.map((r) => r.y)) + TOLERANCE);
    }
  });
}

test("a last card's badge leaves the seat's initial readable", async ({ page, baseURL }) => {
  test.setTimeout(2 * 60_000);
  await page.setViewportSize(PHONES[0]);
  const holding = [["3_hearts", "4_hearts", "6_clubs", "8_spades", "9_hearts"], ["10_clubs"], ["J_diamonds"], ["Q_clubs"]];
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, holding }), { holdTurn: true });
  await atRest(page, '[data-testid="game-table"]');
  const seats = await page.locator('[data-testid="seat-ring"]').evaluateAll((rings) =>
    rings.map((ring) => {
      const disc = ring.querySelector('[data-testid="seat-disc"]');
      const glyph = disc && [...disc.querySelectorAll("*")].find((e) => e.childElementCount === 0 && e.textContent?.trim());
      const badge = ring.querySelector('[data-testid="seat-card-count"]');
      const range = document.createRange();
      if (glyph) range.selectNodeContents(glyph);
      const r = (b: DOMRect | undefined) => b && { x: b.x, y: b.y, width: b.width, height: b.height };
      return { glyph: r(glyph ? range.getBoundingClientRect() : undefined), badge: r(badge?.getBoundingClientRect()), label: badge?.textContent ?? "" };
    })
  );
  expect(seats.length).toBe(3);
  for (const [i, s] of seats.entries()) {
    expect(s.glyph && s.badge, `seat ${i} draws no initial or no badge`).toBeTruthy();
    expect(s.label, `seat ${i}'s badge`).toBe("1");
    expect(overlaps(s.glyph!, s.badge!), `seat ${i}: the badge ${JSON.stringify(s.badge)} covers the initial ${JSON.stringify(s.glyph)}`).toBe(false);
  }
});
