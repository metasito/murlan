// tests/e2e/tableDpr3.spec.ts — the table a DPR 3 phone draws is the table a DPR 2 one draws.
//
// Phones ship at DPR 3 and every other pixel check here runs at 1 or 2, so a seam, a hairline or a
// canvas that only goes wrong at 3 passed them all. One seeded table at rest, drawn at DPR 3 and at
// DPR 2 on the same handset, each box-averaged to one sample per point, compared point by point.
// Text is hidden from both: glyphs are hinted per DPR and differ by more than any limit here. So do a
// card's own numeral and pips at the tip of a curve, so a single point is compared without them, and a
// line across them with them.
import type { Browser, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { heldTurnTable, STAGE } from "./helpers/seededTables";
import { installVirtualClock, stepFrames, stepUntil } from "./helpers/virtualClock";
import { HAND_CARD_BOXES } from "./helpers/selectors";
import { PHONES } from "./helpers/phones";
import { sideBySide } from "./helpers/sideBySide";
import { PNG } from "pngjs";

// Phones draw glyphs at fractional advances; headless Chromium on Linux rounds each per density, and a box sized to its words moves by a point.
test.use({ launchOptions: { args: ["--font-render-hinting=none"] } });

const PHONE = PHONES.find((p) => p.name === "iPhone 16 Pro")!;
const SEED = 1255;
/** Past the restored table's entrance. */
const SETTLE = 120;
const NO_TEXT = "* { color: transparent !important; text-shadow: none !important; }";
/** A card's face is one picture, its numeral and pips in it. */
const FACES = '[data-testid="card-box"] img';
const NO_MARKS = `${NO_TEXT} ${FACES} { visibility: hidden !important; }`;

/**
 * Levels, in the worst channel, at which one point is off its DPR 2 twin: a one-device-pixel line
 * 120 levels off its ground moves its point by 40.
 */
const POINT_DIFF = 40;
/**
 * A fainter line moves each point it crosses less, but crosses them in a row: this many, each this
 * far off. Not lower: the rail's grain, resampled per DPR, runs along its curve at 8 levels for
 * hundreds of points; a one-device-pixel line 36 levels off its ground still moves its points by 12.
 */
const RUN_DIFF = 12;
const RUN_LENGTH = 14;

const drawnSharp = (page: Page) =>
  page.evaluate(() =>
    ([["table-picture", "/table/sharp/"], ["seat-back", "/cards/large/"], ["card-box", "/cards/faces/"]] as const).every(([of, from]) => {
      const drawn = [...document.querySelectorAll<HTMLElement>(`[data-testid="${of}"]`)];
      return drawn.length > 0 && drawn.every((el) => (el.querySelector("img")?.src ?? getComputedStyle(el).backgroundImage).includes(from));
    })
  );

/**
 * Chromium shrinks a picture from whichever smaller copy of it is ready, so backs that share one are drawn a few levels
 * apart by which of them came first. A picture of its own is always shrunk from itself.
 */
const ownPictures = (page: Page) =>
  page.evaluate(async () => {
    const backs = [...document.querySelectorAll<HTMLElement>('[data-testid="seat-back"]')];
    await Promise.all(
      backs.map(async (back, i) => {
        const shared = getComputedStyle(back).backgroundImage;
        const url = shared.match(/url\("([^"]+)"\)/)![1];
        const own = Object.assign(new Image(), { src: `${url}?${i}` });
        await own.decode();
        back.style.backgroundImage = shared.replace(url, own.src);
      })
    );
  });

type Rgba = { width: number; height: number; data: Buffer };

async function tableAt(browser: Browser, baseURL: string, deviceScaleFactor: number): Promise<{ whole: Rgba; unmarked: Rgba }> {
  const context = await browser.newContext({ viewport: STAGE, deviceScaleFactor, locale: "it-IT", baseURL, reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    await installVirtualClock(page, SEED);
    await heldTurnTable(page, baseURL);
    await stepUntil(page, () => page.locator(HAND_CARD_BOXES).first().isVisible(), "the viewer's hand");
    // Soft copies stand until the sharp ones have come, and one that takes its place breaks off a decode: the sharp table is compared.
    await stepUntil(page, () => drawnSharp(page), "the sharp table, cards and backs");
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await ownPictures(page);
    await stepFrames(page, SETTLE, "0");
    expect(await page.evaluate(() => devicePixelRatio)).toBe(deviceScaleFactor);
    expect(await page.locator(FACES).count(), "the cards' faces are drawn").toBeGreaterThan(0);
    const [whole, unmarked] = [
      PNG.sync.read(await page.screenshot({ type: "png", style: NO_TEXT })),
      PNG.sync.read(await page.screenshot({ type: "png", style: NO_MARKS })),
    ];
    for (const shot of [whole, unmarked]) expect([shot.width, shot.height]).toEqual([STAGE.width * deviceScaleFactor, STAGE.height * deviceScaleFactor]);
    expect(whole.data.equals(unmarked.data), "the marks are out of one of the two").toBe(false);
    return { whole, unmarked };
  } finally {
    await context.close();
  }
}

function perPoint({ width, data }: Rgba, dpr: number): Float32Array {
  const out = new Float32Array(STAGE.width * STAGE.height * 3);
  for (let y = 0; y < STAGE.height; y++)
    for (let x = 0; x < STAGE.width; x++)
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let dy = 0; dy < dpr; dy++) for (let dx = 0; dx < dpr; dx++) sum += data[((y * dpr + dy) * width + x * dpr + dx) * 4 + c];
        out[(y * STAGE.width + x) * 3 + c] = sum / (dpr * dpr);
      }
  return out;
}

type Run = { x: number; y: number; along: "row" | "column"; length: number };

function runs(diff: Float32Array, atLeast: number): Run[] {
  const { width, height } = STAGE;
  const found: Run[] = [];
  const scan = (along: Run["along"], lines: number, span: number, at: (line: number, i: number) => number) => {
    for (let line = 0; line < lines; line++)
      for (let i = 0, start = 0; i <= span; i++) {
        if (i < span && diff[at(line, i)] >= atLeast) continue;
        if (i - start >= RUN_LENGTH) found.push(along === "row" ? { x: start, y: line, along, length: i - start } : { x: line, y: start, along, length: i - start });
        start = i + 1;
      }
  };
  scan("row", height, width, (y, x) => y * width + x);
  scan("column", width, height, (x, y) => y * width + x);
  return found;
}

test("a seeded table at DPR 3 draws what it draws at DPR 2, point for point", async ({ browser, baseURL }) => {
  test.setTimeout(3 * 60_000);
  expect({ width: PHONE.width, height: PHONE.height }).toEqual(STAGE);
  const [three, two] = await sideBySide([3, 2].map((dpr) => () => tableAt(browser, baseURL!, dpr)));
  const between = (shot: "whole" | "unmarked") => {
    const [a, b] = [perPoint(three[shot], 3), perPoint(two[shot], 2)];
    return Float32Array.from({ length: STAGE.width * STAGE.height }, (_, i) => Math.max(...[0, 1, 2].map((c) => Math.abs(a[i * 3 + c] - b[i * 3 + c]))));
  };
  const diff = between("unmarked");
  const off = [...diff.keys()].filter((i) => diff[i] >= POINT_DIFF).map((i) => ({ x: i % STAGE.width, y: Math.floor(i / STAGE.width), by: Math.round(diff[i]) }));
  const seams = runs(between("whole"), RUN_DIFF);
  console.log(`worst point ${diff.reduce((a, b) => Math.max(a, b), 0).toFixed(1)}, ${off.length} at ${POINT_DIFF} or more; ${seams.length} runs of ${RUN_LENGTH} at ${RUN_DIFF} or more`);
  expect(off.slice(0, 20), `${off.length} points on ${PHONE.name} at DPR 3 are ${POINT_DIFF} or more levels off DPR 2`).toEqual([]);
  expect(seams.slice(0, 20), `${seams.length} runs of ${RUN_LENGTH} points on ${PHONE.name} at DPR 3 are each ${RUN_DIFF} or more levels off DPR 2`).toEqual([]);
});
