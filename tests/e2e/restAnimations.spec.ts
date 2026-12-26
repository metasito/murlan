// tests/e2e/restAnimations.spec.ts — a table at rest runs nothing (rule 51): no animation in the document, no canvas but
// the effects' own idle one, and no CanvasKit fetched, with motion on and the viewer on move. Counted per stepped frame on the virtual
// clock too, so a slow runner cannot pass by drawing fewer frames: no canvas drawn, no frame loop, no style written, no other
// change to the document and no React commit, but for a turn's clock while one runs.
import type { Page, TestInfo } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeOnVirtualClock, resumeSaved } from "./helpers/offlineSeed";
import { openOnlineTable } from "./helpers/onlineTable";
import { countRenders, startRenderCounts, TAKE_RENDER_COUNTS, type RenderCounts } from "./helpers/renderCounters";
import { botMove, heldTurnTable, playLowest } from "./helpers/seededTables";
import { HAND_CARD_BOXES } from "./helpers/selectors";
import { atRest } from "./helpers/settle";
import { installVirtualClock, stepFrames, stepUntil, STEP_MS } from "./helpers/virtualClock";
import { SETTINGS_KEY } from "../../lib/storageKeys";
import type { OfflineClock } from "../../lib/game/turnSchedule";

const SAMPLES = 40;

test.use({ reducedMotion: "no-preference", viewport: { width: 874, height: 402 } });

const withClock = (page: Page, offlineClock: OfflineClock) =>
  page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify({ offlineClock })] as const);

test("a table at rest runs no animation and holds no canvas but the effects' own", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const wasm: string[] = [];
  page.on("request", (r) => void (r.url().endsWith(".wasm") && wasm.push(r.url())));
  // The turn clock's own drain is the one thing a waiting table moves.
  await withClock(page, "off");
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, turn: 0 }), { holdTurn: true });
  await atRest(page, '[data-testid="game-table"]');
  const running = await page.evaluate(async (samples) => {
    const seen = new Set<string>();
    for (let i = 0; i < samples; i++) {
      for (const a of document.getAnimations()) if (a.playState === "running") seen.add(((a.effect as KeyframeEffect).target as HTMLElement).dataset.testid ?? "(no testid)");
      await new Promise(requestAnimationFrame);
    }
    return [...seen];
  }, SAMPLES);
  expect(running, "animations running on a table at rest").toEqual([]);
  expect(await page.locator("canvas").evaluateAll((all) => all.map((c) => c.dataset.testid)), "canvases on the page").toEqual(["particles"]);
  expect(wasm, "CanvasKit fetched").toEqual([]);
});

/** Four seconds: past the bots' longest thought, so a loop that only wakes now and then is seen. */
const WINDOW = Math.ceil(4000 / STEP_MS);
/** Past a restored table's entrance, or a throw's flight, landing and the hand-off to the next seat. */
const SETTLE = 300;
/** The views a turn's clock may move: the ring at a seat, and the ring round the viewer's key. */
const CLOCK = '[data-testid="seat-turn-clock"], [data-testid="key-clock"]';

interface Seen {
  draws: number;
  /** `requestAnimationFrame` callbacks a frame, over the window. */
  loops: number;
  frameCallbacks: number;
  commits: number;
  /** Changes to the document outside the turn's clock, by what changed on which view; and those inside it, a frame. */
  changes: Record<string, number>;
  clock: number;
  animations: string[];
}

/** Before the first navigation: React reports every commit to the hook its developer tools install. */
async function countChanges(page: Page): Promise<void> {
  await countRenders(page);
  await page.addInitScript((clock: string) => {
    let commits = 0;
    let changes: Record<string, number> = {};
    let inClock = 0;
    Object.defineProperty(window, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
      value: { renderers: new Map(), supportsFiber: true, isDisabled: false, checkDCE: () => {}, inject: () => 1, onScheduleFiberRoot: () => {}, onCommitFiberUnmount: () => {}, onPostCommitFiberRoot: () => {}, onCommitFiberRoot: () => void commits++ },
    });
    const nameOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest("[data-testid]")?.getAttribute("data-testid") ?? "(untagged)";
    const seen = (records: MutationRecord[]) => {
      for (const r of records) {
        const el = r.target instanceof Element ? r.target : r.target.parentElement;
        if (el?.closest(clock)) inClock++;
        else changes[`${r.attributeName ?? r.type} on ${nameOf(r.target)}`] = (changes[`${r.attributeName ?? r.type} on ${nameOf(r.target)}`] ?? 0) + 1;
      }
    };
    const observer = new MutationObserver(seen);
    document.addEventListener("DOMContentLoaded", () => observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }));
    (window as unknown as { murlanChanges: () => unknown }).murlanChanges = () => {
      seen(observer.takeRecords());
      const out = { commits, changes, clock: inClock };
      [commits, changes, inClock] = [0, {}, 0];
      return out;
    };
  }, CLOCK);
}

const RUNNING = `document.getAnimations().map((a) => a.effect.target.closest("[data-testid]")?.dataset.testid ?? "(untagged)")`;

/** What moved over `frames` frames: stepped ones on the virtual clock, or the browser's own. */
async function over(page: Page, frames: number, stepped = true): Promise<Seen> {
  await page.evaluate(`${TAKE_RENDER_COUNTS}, window.murlanChanges()`);
  const running = stepped ? await stepFrames<string[]>(page, frames, RUNNING) : [];
  if (!stepped) {
    // fixed wait on purpose: what the browser moves by itself is counted over this much real time
    await page.waitForTimeout(frames * STEP_MS);
    running.push(await page.evaluate<string[]>(RUNNING));
  }
  const [counts, { commits, changes, clock }] = await page.evaluate<[RenderCounts, Pick<Seen, "commits" | "changes" | "clock">]>(`[${TAKE_RENDER_COUNTS}, window.murlanChanges()]`);
  if (stepped) expect(counts.frames, "frames the page ran").toBe(frames);
  else expect(counts.frames, "frames the page ran").toBeGreaterThan(0);
  const sum = (r: Record<string, number>) => Object.values(r).reduce((n, v) => n + v, 0);
  return { draws: sum(counts.draws), loops: sum(counts.loops) / counts.frames, frameCallbacks: counts.maxFrameCallbacks, commits, changes, clock: clock / counts.frames, animations: [...new Set(running.flat())] };
}

const NOTHING: Seen = { draws: 0, loops: 0, frameCallbacks: 0, commits: 0, changes: {}, clock: 0, animations: [] };

async function settledTable(page: Page, clock: OfflineClock, open: () => Promise<unknown>): Promise<void> {
  await installVirtualClock(page, 1255);
  await countChanges(page);
  await withClock(page, clock);
  await open();
  await stepUntil(page, () => page.locator(HAND_CARD_BOXES).first().isVisible(), "the viewer's hand");
  await startRenderCounts(page);
  await stepFrames(page, SETTLE);
}

test("a settled table draws nothing on the viewer's turn and on an opponent's, and both plays between them are seen", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await settledTable(page, "off", () => heldTurnTable(page, baseURL!));
  expect(await over(page, WINDOW), "the viewer's turn").toEqual(NOTHING);

  const moves = async (play: () => Promise<unknown>, who: string) => {
    await page.evaluate(`${TAKE_RENDER_COUNTS}, window.murlanChanges()`);
    await play();
    const seen = await over(page, SETTLE);
    expect(seen.draws, `${who}: canvas draws`).toBeGreaterThan(0);
    expect(seen.loops, `${who}: frame loops`).toBeGreaterThan(0);
    expect(seen.commits, `${who}: React commits`).toBeGreaterThan(0);
    expect(Object.keys(seen.changes).filter((what) => what.startsWith("style on")).length, `${who}: views restyled`).toBeGreaterThan(0);
  };
  await moves(() => playLowest(1)(page), "the viewer's play");
  expect(await over(page, WINDOW), "an opponent's turn").toEqual(NOTHING);
  await moves(() => botMove(page), "the opponent's play");
  expect(await over(page, WINDOW), "the next opponent's turn").toEqual(NOTHING);
});

const cost = (info: TestInfo, whose: string, seen: Seen) => {
  info.annotations.push({ type: `what ${whose} clock moves`, description: JSON.stringify(seen) });
  console.log(`what ${whose} clock moves: ${JSON.stringify(seen)}`);
};

test("on the viewer's timed turn only the ring round the key and the spoken seconds move, once a second", async ({ page, baseURL }, info) => {
  test.setTimeout(180_000);
  const follow = offlineSave({ seats: 4, turn: 0, pile: { cards: ["4_clubs"], by: 3 }, holding: [["5_clubs", "6_hearts", "9_clubs"], ["7_hearts", "8_spades"], ["10_clubs", "J_hearts"], ["Q_spades", "K_clubs"]] });
  await settledTable(page, "standard", () => resumeOnVirtualClock(page, baseURL!, follow));
  const seen = await over(page, WINDOW);
  cost(info, "the viewer's", seen);
  // The turn's name carries the seconds to a screen reader that lands on it.
  expect(seen).toEqual({ ...NOTHING, commits: seen.commits, clock: seen.clock, changes: { "aria-label on game-hud-stack": 4 } });
  expect(seen.commits, "the ring's steps in four seconds").toBe(4);
  expect(seen.clock, "the ring gives way").toBeGreaterThan(0);
});

test("online, on an opponent's timed turn only the ring at their seat moves", async ({ browser, baseURL }, info) => {
  test.setTimeout(240_000);
  const table = await openOnlineTable(browser, baseURL!, { playerCount: 2, gameMode: "free_for_all", viewport: { width: 874, height: 402 }, motion: true, prepare: countChanges });
  try {
    const page = table.others[0];
    await page.locator('[data-testid="seat-turn-clock"]').waitFor();
    await startRenderCounts(page);
    // fixed wait on purpose: an online table runs on the real clock, and rests only once the deal's own moves are over
    await page.waitForTimeout(SETTLE * STEP_MS);
    const seen = await over(page, WINDOW, false);
    cost(info, "an opponent's", seen);
    expect(seen).toEqual({ ...NOTHING, loops: seen.loops, clock: seen.clock });
    expect(seen.clock, "the ring drains").toBeGreaterThan(0);
  } finally {
    await table.close();
  }
});
