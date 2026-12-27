// A target (RULES.md 52), set by the owner's ruling of 2026-11-10 that freezes the S4 rest limits.
// tests/e2e/tableAtRest.spec.ts — a settled table draws nothing (rule 51),
// whatever its cloth is drawn with: counted per stepped frame on the virtual clock, so a slow runner cannot pass by drawing fewer frames.
import type { Page, TestInfo } from "@playwright/test";
import { test, expect } from "./fixtures";
import { botMove, heldTurnTable, pass, playLowest, tableNow } from "./helpers/seededTables";
import { installVirtualClock, stepFrames, stepUntil, STEP_MS } from "./helpers/virtualClock";
import { countRenders, startRenderCounts, TAKE_RENDER_COUNTS, type RenderCounts } from "./helpers/renderCounters";
import { HAND_CARD_BOXES } from "./helpers/selectors";
import { clothPainted } from "./helpers/tableTrace";

const VIEWPORT = { width: 874, height: 402 };
const SEED = 1255;
const WINDOW = 240;
const SETTLED = Math.ceil(2000 / STEP_MS);
/** Past the restored table's own entrance. */
const SETTLE = 120;
/** Past a throw's flight, landing and burst, and the light's move to the next seat. */
const AFTER_MOVE = 300;
const PLAY_CONTROL = SETTLE * 2;
const AFTER_CONTROL = AFTER_MOVE - PLAY_CONTROL;
/** A chunk of stepped frames that must come back wholly quiet before a window is read as rest. */
const QUIET_CHUNK = 60;
/** Chunks of grace for work the real browser delivers late; past them the table is not settling, it is looping. */
const QUIET_CHUNKS = 20;

const run = async (page: Page, n: number) => void (await stepFrames(page, n));
const take = (page: Page) => page.evaluate<RenderCounts>(TAKE_RENDER_COUNTS);
const sum = (r: Record<string, number>) => Object.values(r).reduce((n, v) => n + v, 0);

/** Of each card on the pile, how many of its elements cast a shadow. */
const castersPerPileCard = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[id^="card-pile:"]')].map(
      (card) => [card, ...card.querySelectorAll("*")].filter((el) => /rgba?\(0, 0, 0[,)]/.test(getComputedStyle(el).boxShadow)).length
    )
  );

/**
 * Settled is observed, not assumed from a fixed count of stepped frames: a media change, a resize
 * and a transition's end reach the page on the browser's real clock, so their bookkeeping can land
 * after any fixed settle has been stepped past, inside the window read as rest. Real frames and
 * tasks are drained, then stepped chunks run until one is wholly quiet — no draws, no style
 * writes, no frame callbacks, no `requestAnimationFrame` caller. A table that never goes quiet
 * fails here, naming its callers, rather than passing by being waited out.
 */
async function quiesce(page: Page, state: string): Promise<void> {
  let last: RenderCounts | undefined;
  for (let chunk = 0; chunk < QUIET_CHUNKS; chunk++) {
    await page.evaluate(async () => {
      await window.murlanRealFrame();
      await window.murlanRealFrame();
      for (let k = 0; k < 3; k++) await window.murlanTask();
    });
    await take(page);
    await run(page, QUIET_CHUNK);
    last = await take(page);
    const quiet =
      sum(last.draws) === 0 &&
      last.readPixels === 0 &&
      sum(last.styles) === 0 &&
      last.maxFrameCallbacks === 0 &&
      Object.keys(last.loops).length === 0;
    if (quiet) return;
  }
  expect(
    last && { draws: last.draws, styles: last.styles, loops: last.loops, frameCallbacks: last.maxFrameCallbacks },
    `${state}: the table never went quiet in ${QUIET_CHUNKS * QUIET_CHUNK} stepped frames`
  ).toEqual({ draws: {}, styles: {}, loops: {}, frameCallbacks: 0 });
}

async function expectAtRest(page: Page, info: TestInfo, state: string, length: number): Promise<void> {
  await quiesce(page, state);
  await take(page);
  await run(page, length);
  const counts = await take(page);
  const seen = {
    frames: counts.frames,
    draws: sum(counts.draws),
    readPixels: counts.readPixels,
    styles: sum(counts.styles),
    loopCallers: Object.keys(counts.loops).length,
    loops: counts.loops,
    frameCallbacks: counts.maxFrameCallbacks,
    frameCallbacksAtEnd: counts.frameCallbacks,
  };
  const label = `${state}, frames 0–${length} at rest`;
  info.annotations.push({ type: label, description: JSON.stringify(seen) });
  console.log(`${label}: ${JSON.stringify(seen)}`);
  expect(seen.frames, `${label}: frames the page ran`).toBe(length);
  expect(seen.draws, `${label}: canvas draws`).toBe(0);
  expect(seen.readPixels, `${label}: pixels read back from a canvas`).toBe(0);
  expect(seen.styles, `${label}: style writes under the table`).toBe(0);
  expect(seen.frameCallbacks, `${label}: the most Reanimated frame callbacks active in a frame`).toBe(0);
  expect(seen.loopCallers, `${label}: requestAnimationFrame callers`).toBe(0);
}

test("a settled table draws nothing in five states, and draws a play", async ({ browser, baseURL }, info) => {
  test.setTimeout(4 * 60_000);
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, locale: "it-IT", baseURL });
  const page = await context.newPage();
  await installVirtualClock(page, SEED);
  await countRenders(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await heldTurnTable(page, baseURL!);
  await stepUntil(page, () => clothPainted(page), "the cloth painted");
  await stepUntil(page, () => page.locator(HAND_CARD_BOXES).first().isVisible(), "the viewer's hand");
  await startRenderCounts(page);
  await run(page, SETTLE);
  await expectAtRest(page, info, "1. the viewer's turn, motion on", WINDOW);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await run(page, SETTLE);
  await expectAtRest(page, info, "2. the viewer's turn, reduced motion", WINDOW);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await run(page, SETTLE);
  await take(page);
  await playLowest(1)(page);
  const played = await stepFrames<RenderCounts>(page, PLAY_CONTROL, TAKE_RENDER_COUNTS);
  const framesWith = (read: (f: RenderCounts) => number) => played.filter((f) => read(f) > 0).length;
  const control = {
    draws: framesWith((f) => sum(f.draws)),
    cardStyles: framesWith((f) => f.styles.cards ?? 0),
    loops: framesWith((f) => sum(f.loops)),
    frameCallbacks: framesWith((f) => f.maxFrameCallbacks),
  };
  info.annotations.push({ type: "frames of a play that showed work", description: JSON.stringify(control) });
  console.log(`frames of a play that showed work, of ${PLAY_CONTROL}: ${JSON.stringify(control)}`);
  for (const [what, frames] of Object.entries(control)) expect(frames, `frames of a play with ${what}: none, and a count of 0 at rest proves nothing`).toBeGreaterThan(0);
  await run(page, AFTER_CONTROL);
  expect(await castersPerPileCard(page), "elements that cast a shadow, by pile card").toEqual([1]);
  await expectAtRest(page, info, "3. a bot on move over the viewer's card, motion on", SETTLED);

  const beforeBot = await tableNow(page);
  await botMove(page);
  const afterBot = await tableNow(page);
  expect(afterBot.held, "the bot played cards, rather than passing").toBeLessThan(beforeBot.held);
  expect(afterBot.said, "the table's state sentence after the bot's play").not.toBe(beforeBot.said);
  await run(page, AFTER_MOVE);
  const landed = await tableNow(page);
  expect(landed.pile.filter((id) => !beforeBot.pile.includes(id)).length, "the bot's cards on the pile").toBe(beforeBot.held - afterBot.held);
  expect(landed.flying, "cards still flying after the bot's play").toBe(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await run(page, SETTLE);
  await expectAtRest(page, info, "4. after a bot's play, reduced motion", SETTLED);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await run(page, SETTLE);
  const beforePass = await tableNow(page);
  await pass(page);
  const afterPass = await tableNow(page);
  expect(afterPass.said, "the turn moved on the pass").not.toBe(beforePass.said);
  expect(afterPass.held, "cards left the opponents' hands on a pass").toBe(beforePass.held);
  await run(page, AFTER_MOVE);
  await expectAtRest(page, info, "5. after a pass, motion on", SETTLED);
  await context.close();
});
