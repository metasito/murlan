// tests/e2e/resultActions.spec.ts — a match ends on the felt (#1267): the score pill becomes the
// board, its actions sit as a pair inside it below the rows, Home then New match, and Nuova
// match deals a new match without leaving the table.
//
// Only a browser can answer it: `react-test-renderer` never runs flexbox, so a native test cannot
// say where the pair landed relative to the board. The match is seeded one card from its end,
// that card is played, and the window is then resized through the list.
import { test, expect } from "./fixtures";
import { driveGameToCompletion } from "./helpers/bot";
import { offlineSave, oneCardFromFinishing, resumeSaved, seedSave } from "./helpers/offlineSeed";
import { openApp } from "./helpers/navigation";
import { atRest } from "./helpers/settle";
import { card } from "../support/game.ts";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";
import { LOCALE_KEY } from "../../lib/storageKeys.ts";
import { USERNAME_MAX } from "../../shared/username.ts";

const PRIMARY = "btn-new-match";
const BOARD = '[data-testid="score-pill-layer"]';
/** Layout rounds; a sub-pixel overlap is not something anyone can see. */
const TOLERANCE = 1;

/** The game screens are landscape-locked: phone, small phone and tablet. */
const VIEWPORTS = [
  { name: "phone landscape", width: 844, height: 390 },
  { name: "small phone landscape", width: 667, height: 375 },
  { name: "iPad landscape", width: 1112, height: 834 },
];

type Rect = { x: number; y: number; width: number; height: number };

async function rects(page: import("@playwright/test").Page, ids: string[], width: number): Promise<Rect[]> {
  await page.waitForFunction(
    ({ ids, width }) =>
      window.innerWidth === width &&
      ids.every((id) => {
        const r = document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
        return !!r && r.width > 0 && r.height > 0;
      }),
    { ids, width }
  );
  return page.evaluate(
    (ids) =>
      ids.map((id) => {
        const r = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
    ids
  );
}

test("the board's actions read as a pair inside it, below the rows, at every landscape size", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(2 * 60_000);
  await resumeSaved(page, baseURL!, oneCardFromFinishing({ seats: 2, length: "single", last: card("5", "hearts") }));
  await driveGameToCompletion(page, {
    isFinished: (p) => p.getByTestId("btn-home").isVisible(),
    log: (line) => test.info().annotations.push({ type: "move", description: line }),
  });
  await expect(page).toHaveURL(/\/game/);

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await atRest(page, BOARD);
    const [board, winnerRow, home, primary] = await rects(
      page,
      ["score-pill-panel", "score-pill-winner-row", "btn-home", PRIMARY],
      vp.width
    );

    const inside = (r: Rect) =>
      r.x >= board.x - TOLERANCE &&
      r.y >= board.y - TOLERANCE &&
      r.x + r.width <= board.x + board.width + TOLERANCE &&
      r.y + r.height <= board.y + board.height + TOLERANCE;
    expect(inside(home), `at ${vp.name} Home sits outside the board`).toBe(true);
    expect(inside(primary), `at ${vp.name} New match sits outside the board`).toBe(true);
    expect(Math.abs(home.y - primary.y), `at ${vp.name} the actions are not on one line`).toBeLessThanOrEqual(TOLERANCE);
    expect(home.x + home.width, `at ${vp.name} Home does not lead New match`).toBeLessThanOrEqual(primary.x + TOLERANCE);
    expect(home.y, `at ${vp.name} the actions are not below the winner's row`).toBeGreaterThan(winnerRow.y + winnerRow.height);
    expect(
      board.x >= -TOLERANCE && board.x + board.width <= vp.width + TOLERANCE && board.y + board.height <= vp.height + TOLERANCE,
      `at ${vp.name} the board reaches past the window`
    ).toBe(true);
  }

  await page.getByTestId(PRIMARY).click();
  await expect(page.getByTestId("btn-home"), "New match left the board standing").toHaveCount(0, { timeout: 15_000 });
  await expect(page).toHaveURL(/\/game/);
});

test("the winner line keeps its words apart, whole and on one line around the longest name", async ({ page, baseURL }) => {
  test.setTimeout(3 * 60_000);
  await page.setViewportSize({ width: 667, height: 375 });
  const longest = "Wm".repeat(USERNAME_MAX).slice(0, USERNAME_MAX);
  for (const [locale, L] of Object.entries({ en, it, sq })) {
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LOCALE_KEY, locale]);
    const save = offlineSave({ seats: 2, length: "single", turn: 1, names: ["Ana", longest], holding: [["4_clubs", "6_spades"], ["9_hearts"]] });
    await seedSave(page, save);
    await openApp(page, baseURL!);
    await page.getByRole("button", { name: L["home.resumeGame"] }).click();
    await page.getByTestId("btn-home").waitFor();
    await atRest(page, BOARD);
    const line = await page.getByTestId("match-winner-name").evaluate((el) => {
      const box = el.closest('[data-testid="match-winner"]')!.getBoundingClientRect();
      const runs = [...el.children].map((run) => {
        const words = run.firstChild as Text;
        const text = words.data;
        const range = document.createRange();
        range.setStart(words, text.length - text.trimStart().length);
        range.setEnd(words, text.trimEnd().length);
        const [ink, at] = [range.getBoundingClientRect(), run.getBoundingClientRect()];
        return { height: at.height, mid: at.y + at.height / 2, left: Math.max(ink.left, at.left), right: Math.min(ink.right, at.right) };
      });
      return { runs, box: { left: box.left, right: box.right } };
    });
    expect(line.runs.length, `${locale}: the words and the name`).toBeGreaterThan(1);
    line.runs.forEach((run, i) => {
      expect(run.height, `${locale}: run ${i} stands on one line`).toBeCloseTo(Math.min(...line.runs.map((r) => r.height)), 0);
      expect(Math.abs(run.mid - line.runs[0].mid), `${locale}: run ${i} is level`).toBeLessThan(1);
      if (i > 0) expect(run.left - line.runs[i - 1].right, `${locale}: a space before run ${i}`).toBeGreaterThan(1.5);
    });
    expect(line.runs[0].left - line.box.left, `${locale}: clear of the box's left edge`).toBeGreaterThan(2);
    expect(line.box.right - line.runs.at(-1)!.right, `${locale}: clear of the box's right edge`).toBeGreaterThan(2);
  }
});
