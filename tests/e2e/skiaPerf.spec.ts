// tests/e2e/skiaPerf.spec.ts — what the table costs a frame at a phone's CPU, held to
// tests/e2e/helpers/skiaPerfBudgets.ts (RULES.md 51). Counted per stepped frame on the virtual
// clock, so a slow runner cannot pass by drawing fewer frames.
import type { CDPSession, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { botMove, heldTurnTable, playLowest, tableNow } from "./helpers/seededTables";
import { installVirtualClock, stepThen, stepUntil, STEP_MS } from "./helpers/virtualClock";
import { countRenders, startRenderCounts, TAKE_RENDER_COUNTS, type RenderCounts } from "./helpers/renderCounters";
import { HAND_CARD_BOXES } from "./helpers/selectors";
import { BUDGETS, type WindowBudget } from "./helpers/skiaPerfBudgets";
import { clothPainted } from "./helpers/tableTrace";

const VIEWPORT = { width: 874, height: 402 };
const SEED = 1255;
/** Lighthouse's mobile CPU preset. */
const PHONE_CPU_RATE = 4;
const SETTLE = 120;
const WINDOW = 240;
/** By frame of the turn's window: the three bots answer the viewer's throw. */
const BOT_MOVES = [60, 120, 180];
/** The same predicate as the recorder's `transformed` (tests/e2e/webPerf.spec.ts), so the two read alike. */
const DOCUMENT_COUNTS = () => {
  const all = [...document.querySelectorAll("*")];
  return {
    domNodes: all.length,
    transformed: all.filter((el) => {
      const t = getComputedStyle(el).transform;
      return t && t !== "none";
    }).length,
  };
};

interface DocHigh {
  domNodes: number;
  transformed: number;
  /** What the counts themselves took, kept out of the window's script and task ms. */
  ms: number;
}

/** Read after every frame in the page itself, so the high-water mark costs no round trip per frame. */
const FRAME_READ = `(async () => {
  await new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => resolve();
    ch.port2.postMessage(null);
  });
  const counts = ${TAKE_RENDER_COUNTS};
  const t0 = performance.now();
  const d = (${DOCUMENT_COUNTS})();
  const h = window.murlanDocHigh;
  h.domNodes = Math.max(h.domNodes, d.domNodes);
  h.transformed = Math.max(h.transformed, d.transformed);
  h.ms += performance.now() - t0;
  return counts;
})()`;

interface Measured {
  frames: number;
  glDrawsPerFrame: number;
  canvas2dDraws: number;
  offscreenDraws: number;
  readPixels: number;
  styleWrites: number;
  cardStyles: number;
  domNodes: number;
  transformed: number;
  scriptMsPerFrame: number;
  taskMsPerFrame: number;
  longTasks: number;
}

async function metrics(cdp: CDPSession) {
  const { metrics: all } = await cdp.send("Performance.getMetrics");
  const of = (name: string) => all.find((m) => m.name === name)?.value ?? 0;
  return { task: of("TaskDuration") * 1000, script: of("ScriptDuration") * 1000 };
}

async function measure(page: Page, cdp: CDPSession, at: Record<number, (page: Page) => Promise<void>> = {}): Promise<Measured> {
  await page.evaluate(() => {
    const w = window as unknown as { murlanLongTasks: number; murlanLongTaskObserver?: PerformanceObserver };
    w.murlanLongTasks = 0;
    w.murlanLongTaskObserver?.disconnect();
    w.murlanLongTaskObserver = new PerformanceObserver((list) => (w.murlanLongTasks += list.getEntries().length));
    w.murlanLongTaskObserver.observe({ type: "longtask" });
  });
  await page.evaluate(() => ((window as unknown as { murlanDocHigh: DocHigh }).murlanDocHigh = { domNodes: 0, transformed: 0, ms: 0 }));
  await stepThen(page, null, TAKE_RENDER_COUNTS);
  const from = await metrics(cdp);
  const frames: RenderCounts[] = [];
  for (let i = 1; i <= WINDOW; i++) {
    frames.push(await stepThen<RenderCounts>(page, STEP_MS, FRAME_READ));
    await at[i]?.(page);
  }
  const to = await metrics(cdp);
  const high = await page.evaluate(() => (window as unknown as { murlanDocHigh: DocHigh }).murlanDocHigh);
  const aside = { task: high.ms, script: high.ms };
  const longTasks = await page.evaluate(() => (window as unknown as { murlanLongTasks: number }).murlanLongTasks);
  const sum = (of: (f: RenderCounts) => number) => frames.reduce((s, f) => s + of(f), 0);
  const drawn = (kind: string) => sum((f) => Object.entries(f.draws).reduce((t, [k, v]) => t + (k.endsWith(kind) ? v : 0), 0));
  const per = (x: number) => +(x / WINDOW).toFixed(2);
  return {
    frames: frames.reduce((s, f) => s + f.frames, 0),
    glDrawsPerFrame: per(drawn(" webgl")),
    canvas2dDraws: drawn(" 2d"),
    offscreenDraws: sum((f) => f.draws.offscreen ?? 0),
    readPixels: sum((f) => f.readPixels),
    styleWrites: sum((f) => Object.values(f.styles).reduce((t, v) => t + v, 0)),
    cardStyles: sum((f) => f.styles.cards ?? 0),
    domNodes: high.domNodes,
    transformed: high.transformed,
    scriptMsPerFrame: per(to.script - from.script - aside.script),
    taskMsPerFrame: per(to.task - from.task - aside.task),
    longTasks,
  };
}

function holds(m: Measured, budget: WindowBudget, what: string) {
  expect.soft(m.frames, `frames the counter saw through ${what}`).toBe(WINDOW);
  expect.soft(m.glDrawsPerFrame, `WebGL draws a frame through ${what}`).toBeLessThanOrEqual(budget.glDrawsPerFrame);
  expect.soft(m.canvas2dDraws, `2D canvas draws through ${what}`).toBeLessThanOrEqual(budget.canvas2dDraws);
  expect.soft(m.offscreenDraws, `offscreen draws through ${what}`).toBeLessThanOrEqual(budget.offscreenDraws);
  expect.soft(m.readPixels, `readPixels through ${what}`).toBeLessThanOrEqual(budget.readPixels);
  expect.soft(m.styleWrites, `style writes through ${what}`).toBeLessThanOrEqual(budget.styleWrites);
  if (budget.cardStyles !== undefined) expect.soft(m.cardStyles, `style writes inside cards through ${what}`).toBeLessThanOrEqual(budget.cardStyles);
  for (const count of ["domNodes", "transformed"] as const) {
    expect.soft(m[count], `${count} in the document through ${what}`).toBeLessThanOrEqual(budget[count]);
    expect.soft(m[count], `${count} in the document through ${what}, against its floor`).toBeGreaterThanOrEqual(budget[`${count}Floor`]);
  }
}

test("the table at a phone's CPU stays inside its budgets, at rest and through a turn", async ({ browser, baseURL }, info) => {
  test.setTimeout(4 * 60_000);
  // DPR 1: at 3 this rasteriser takes over six minutes for the rest window alone.
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, locale: "it-IT", baseURL });
  const page = await context.newPage();
  await installVirtualClock(page, SEED);
  await countRenders(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await heldTurnTable(page, baseURL!);
  await stepUntil(page, () => clothPainted(page), "the cloth painted");
  await stepUntil(page, () => page.locator(HAND_CARD_BOXES).first().isVisible(), "the viewer's hand");
  await startRenderCounts(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: PHONE_CPU_RATE });
  for (let i = 0; i < SETTLE; i++) await stepThen(page, STEP_MS, TAKE_RENDER_COUNTS);

  const rest = await measure(page, cdp);
  const dealt = await tableNow(page);
  const said = [dealt.said];
  await playLowest(1)(page);
  const turn = await measure(page, cdp, Object.fromEntries(BOT_MOVES.map((f) => [f, async (at: Page) => {
    said.push((await tableNow(at)).said);
    await botMove(at);
  }])));
  const played = await tableNow(page);
  said.push(played.said);
  const report = JSON.stringify({ rest, turn, budgets: BUDGETS });
  info.annotations.push({ type: "table perf at 4x", description: report });
  console.log(`table perf at 4x: ${report}`);
  holds(rest, BUDGETS.rest, "the settled table");
  holds(turn, BUDGETS.turn, "the turn");
  expect.soft(turn.cardStyles, "style writes inside cards while the turn played").toBeGreaterThanOrEqual(BUDGETS.turn.cardStylesFloor);
  expect.soft(new Set(said).size, `the table's state sentence, once before the throw and after it and each bot: ${said.join(" | ")}`).toBe(BOT_MOVES.length + 2);
  expect.soft(played.held, "cards the bots hold after the turn").toBeLessThan(dealt.held);
  await context.close();
});
