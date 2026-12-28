// The table's HUD: the round's podium stands on the cloth, a last card's badge clear of the seats (Impeccable
// F5, F13), and the standings hang from the score pill, short of the seats on either side and of the menu key. Only a browser
// can say it: `react-test-renderer` runs no flexbox.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeOnVirtualClock, resumeSaved } from "./helpers/offlineSeed";
import { playLowest } from "./helpers/seededTables";
import { HAND_CARD_BOXES } from "./helpers/selectors";
import { seenRects } from "./helpers/drawnRects";
import { setSafeArea } from "./helpers/safeArea";
import { atRest } from "./helpers/settle";
import { sideBySide } from "./helpers/sideBySide";
import { installVirtualClock, STEP_MS, stepFrames, stepUntil } from "./helpers/virtualClock";
import { ROUND_STEPS, roundResultDealMs } from "../../lib/timeline/roundEnding";
import { OVER_INSET } from "../../components/seatLayout";
import { crowded } from "../../components/tableRects";
import { createDeck } from "../../lib/game/gameEngine";
import { SETTINGS_KEY } from "../../lib/storageKeys";
import { it } from "../../locales/it";

type Box = { x: number; y: number; width: number; height: number };
const PHONES = [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
];
/** Layout rounds; a sub-pixel touch is not something anyone can see. */
const TOLERANCE = 1;
const SEATS = '[data-testid="top-seat"], [data-testid^="side-seat-"], [data-testid="seat-name"]';
const MENU_KEY = `[aria-label="${it["gameTable.settingsA11yLabel"]}"]`;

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
  expect(panel.height, `${where}: the standings never opened`).toBeGreaterThan(rest.height * 2);
  expect(panel.x, `${where}: the standings start before the pill does`).toBeGreaterThanOrEqual(rest.x - TOLERANCE);
  expect(panel.x, `${where}: the standings part from the pill`).toBeLessThan(rest.x + rest.width);
  expect(Math.abs(panel.y - rest.y), `${where}: the standings leave the pill's top`).toBeLessThanOrEqual(TOLERANCE);
}

async function clearOfSeats(page: Page, what: string, selector: string, where: string) {
  const [panel] = await boxes(page, selector);
  expect(panel, `${where}: ${what} is not laid out`).toBeTruthy();
  const seats = await boxes(page, `${SEATS}, ${MENU_KEY}`);
  expect(seats.length, `${where}: not every seat, name and the menu key measured`).toBeGreaterThanOrEqual(7);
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

/** The table's windows, and the notch each phone may have at either side with its home bar under it. */
const FULL_AT = [[568, 320], [667, 375], [740, 360], [844, 390], [932, 430], [1180, 820], [1440, 900]] as const;
const NOTCH = { top: 0, bottom: 21, left: 62, right: 62 };
const NONE = { top: 0, bottom: 0, left: 0, right: 0 };
const LONG_NAMES = ["Ana", "Massimiliano_Ferr_87", "Alessandro_Bianchi_9", "Wilhelmina_Wagner_90"];
const FIVE = ["5_clubs", "6_hearts", "7_spades", "8_diamonds", "9_clubs"];

test("with full hands, long names and a play on it, everything drawn is clear of everything else, the rim and the glass, at every size, with 2, 3 and 4 at the table and played on the left", async ({ browser, baseURL }) => {
  test.setTimeout(4 * 60_000);
  const crowdedAt = async ([seats, playOnLeft]: readonly [2 | 3 | 4, boolean]) => {
    const context = await browser.newContext({ viewport: PHONES[0], locale: "it-IT" });
    const table = `${seats} at the table${playOnLeft ? ", played on the left" : ""}`;
    try {
      const page = await context.newPage();
      await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify({ playOnLeft, offlineClock: "relaxed" })] as const);
      const free = createDeck().map((c) => c.id).filter((id) => !FIVE.includes(id));
      const holding = Array.from({ length: seats }, (_, i) => free.slice(12 * i, 12 * (i + 1)));
      const save = offlineSave({ seats, holding, names: LONG_NAMES, scores: { player_0: 100 }, target: 101, pile: { cards: FIVE, by: 1 }, state: { passCount: seats - 2 } });
      await resumeSaved(page, baseURL!, save, { holdTurn: true });
      const broken: string[] = [];
      for (const [width, height] of FULL_AT)
        for (const insets of width >= 740 && height < 500 ? [NONE, NOTCH] : [NONE]) {
          await page.setViewportSize({ width, height });
          await setSafeArea(page, insets.left, insets.bottom, insets.right, insets.top);
          await atRest(page, '[data-testid="game-table"]');
          const { cloth, ...drawn } = await seenRects(page);
          const where = `${table}, ${width}×${height}${insets === NOTCH ? " with a notch" : ""}`;
          expect(Object.keys(drawn).length, `${where}: only ${Object.keys(drawn).join(", ")} drawn`).toBeGreaterThanOrEqual(7 + 3 * (seats - 1));
          const safe = { x: insets.left, y: insets.top, w: width - insets.left - insets.right, h: height - insets.bottom * OVER_INSET };
          broken.push(...crowded({ drawn, rim: cloth!, safe }).map((said) => `${where}: ${said}`));
        }
      return broken;
    } catch (cause) {
      throw new Error(`with ${table}`, { cause });
    } finally {
      await context.close();
    }
  };
  const told = await sideBySide(([[4, false], [4, true], [3, false], [2, true]] as const).map((table) => () => crowdedAt(table)));
  expect(told.flat()).toEqual([]);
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
      const [note] = shown('[data-testid="round-onward"]');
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
    const result = page.getByTestId("round-onward");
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
      const [note] = await boxes(page, '[data-testid="round-onward"]');
      const [score] = await boxes(page, '[data-testid="score-pill-plate"]');
      expect([frames.length, plates.length, note && score && cloth ? 1 : 0], `${where}: not everything is laid out`).toEqual([4, 4, 1]);
      for (const one of [...frames, ...plates]) expect(overlaps(one, note), `${where}: ${JSON.stringify(one)} reaches the key on`).toBe(false);
      const standing = [...frames, ...plates];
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

/** Which of the open standings' rows something else is drawn over, by what a finger there would touch were everything to take it. */
const rowsUnder = (page: Page) =>
  page.evaluate(() => {
    const all = document.head.appendChild(document.createElement("style"));
    all.textContent = "* { pointer-events: auto !important }";
    const layer = document.querySelector('[data-testid="score-pill-layer"]')!;
    const { left, top, width, height } = document.querySelector('[data-testid="score-pill-plate"]')!.getBoundingClientRect();
    const seen = (el: Element | null): boolean => !el || (Number(getComputedStyle(el).opacity) > 0 && seen(el.parentElement));
    const under: string[] = [];
    for (let across = 0.04; across < 0.97; across += 0.08)
      for (let down = 0.04; down < 0.97; down += 0.04) {
        const over = document.elementsFromPoint(left + width * across, top + height * down).find(seen);
        if (!over || !layer.contains(over)) under.push(`${across.toFixed(2)} across, ${down.toFixed(2)} down: ${over?.closest("[data-testid]")?.getAttribute("data-testid")}`);
      }
    all.remove();
    return under;
  });

for (const seats of [2, 3, 4] as const)
  test(`the standings opened at a round's end lie over the players, whole, and leave them as they were — ${seats} players`, async ({ page, baseURL }) => {
    test.setTimeout(2 * 60_000);
    const sizes = [{ width: 568, height: 320 }, { width: 844, height: 390 }, { width: 1440, height: 900 }];
    await page.setViewportSize(sizes[0]);
    await installVirtualClock(page, SEED);
    const holding = [["4_diamonds", "8_diamonds", "10_hearts", "Q_diamonds"], ["2_hearts"], ["A_hearts"], ["K_clubs"]].slice(0, seats);
    const scores = Object.fromEntries(holding.map((_, i) => [`player_${i}`, 17 - i]));
    await resumeOnVirtualClock(page, baseURL!, offlineSave({ seats, length: "match", turn: seats - 1, holding, scores, names: LONG_NAMES.slice(0, seats) }), undefined, {});
    await stepUntil(page, () => page.getByTestId("round-onward").isVisible(), "the round's result", { chunkMs: STEP_MS });
    await stepFrames(page, PAID_OUT);
    const podium = () => boxes(page, '[data-testid="podium-portrait"], [data-testid="podium-plate"], [data-testid="podium-mine"]');
    const toggle = async () => {
      await page.getByTestId("score-pill").click();
      await stepFrames(page, RELAID);
      await atRest(page, '[data-testid="score-pill-plate"]');
    };
    for (const size of sizes) {
      const where = `${size.width}×${size.height}`;
      await resizeTo(page, size);
      const [before, [rest]] = [await podium(), await boxes(page, '[data-testid="score-pill-plate"]')];
      expect(before.length, `${where}: the players stand on the table`).toBe(2 * seats);
      await toggle();
      const [panel] = await boxes(page, '[data-testid="score-pill-plate"]');
      expect(panel.height, `${where}: the standings never opened`).toBeGreaterThan(rest.height + TOLERANCE);
      expect(panel.x + panel.width <= size.width && panel.y + panel.height <= size.height, `${where}: the standings ${JSON.stringify(panel)} on the glass`).toBe(true);
      expect(await rowsUnder(page), `${where}: the standings are covered`).toEqual([]);
      await toggle();
      expect(await podium(), `${where}: the players, once the standings close`).toEqual(before);
      expect(await boxes(page, '[data-testid="score-pill-plate"]'), `${where}: the score, once they close`).toEqual([rest]);
    }
  });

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
