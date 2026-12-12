// tests/e2e/webPerf.spec.ts — what the web build actually costs a frame.
//
// Expo's Performance Monitor and the React DevTools Profiler are native-only,
// so the platform most players use has no first-party profiler. #95's ceiling
// governs every visual ticket on the #94 map — Reanimated on web is plain
// JavaScript on the main thread, with a documented limit around 100
// concurrently animating components — and that is a budget nobody could
// observe.
//
// This records; it does not gate. The default suite ignores this file, so
// `npm run test:e2e` costs nothing and gains no noise from it. Run it with
// `npm run perf:web`, and see docs/WEB-PERF.md for what the numbers mean and
// what to compare them against.
import { loadavg } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import type { CDPSession, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp, startOfflineGame } from "./helpers/navigation";
import { cards, offlineSave, openSeededGame, resumeSaved } from "./helpers/offlineSeed";
import { openOnlineTable } from "./helpers/onlineTable";
import { driveGameToCompletion, labelSelector, legalGioca, tapAt, toggle } from "./helpers/bot";
import { cardLabel, YOUR_TURN_PREFIX } from "./helpers/labels";
import { HAND_CARDS, TABLE_STATE } from "./helpers/selectors";
import { PAST_HOLD_MS } from "./helpers/press";
import type { timeBotMoves } from "./helpers/botMoveTiming";
import { skiaOnSoftware, untilSkiaFelt } from "./helpers/tableTrace";
import { compositeFailures, traced } from "./helpers/restTrace";
import { CAUSES, taskCauses, type Cause, type RawTraceEvent } from "./helpers/taskCauses";
import { COUNTED, countRenders, startRenderCounts, TAKE_RENDER_COUNTS, type RenderCounts } from "./helpers/renderCounters";
import type { TraceFrame } from "../../lib/e2eTrace";
import { actingSeat, applyMove, dealCards, type GameState } from "../../lib/game/gameEngine.ts";
import { offlineBotMove } from "../../lib/game/autoMove.ts";
import { mulberry32, rng } from "../../lib/game/simulate.ts";
import { FELT_K_CAP } from "../../components/table/feltShader.ts";
const TABLE = '[data-testid="game-table"]';

/** The Skia felt on this software rasteriser, which only an e2e build honours (`drawsOnGpu`, drawsOnGpu.ts). */
const SKIA = process.env.PERF_SKIA === "1";

/** Calibrated per renderer in docs/WEB-PERF.md § The drag floor on SwiftShader. */
const DRAG_FRAMES_FLOOR = SKIA ? 12 : 20;

/** Recorded under PERF_SKIA alone: its counters and trace cost the page they measure. */
interface RenderReport {
  /** Frames per second each canvas drew in, and style writes a second inside cards' views. */
  feltFps: number;
  particlesFps: number;
  cardStylesPerS: number;
  /** Animation-frame callbacks a second by caller, and the Reanimated frame callbacks active in the last frame. */
  loopsPerS: Record<string, number>;
  frameCallbacks: number;
  /** Which felt the trace saw draw through the window. */
  felts: TraceFrame["felt"][];
  /** The k the Skia felt drew at through the window, as it reported it. */
  feltKs: TraceFrame["feltK"][];
}

interface FrameReport extends Partial<RenderReport> {
  frames: number;
  /** Main-thread milliseconds a second, from CDP's `Performance.getMetrics`; of them, script, style recalculation and layout. */
  taskMsPerS: number;
  scriptMsPerS: number;
  styleMsPerS: number;
  layoutMsPerS: number;
  /** Presented frames per second over the window; 60 is a table holding the display's rate. */
  fps: number;
  /** Milliseconds between presented frames — 16.7 is one frame at 60fps. */
  p50: number;
  p95: number;
  worst: number;
  /** Frames that took longer than two 60fps frames to arrive. */
  janky: number;
  longTasks: number;
  longTaskMs: number;
  /** Elements carrying a non-identity transform when sampled. */
  transformed: number;
  domNodes: number;
}

// A phone, not a desktop: the owner's table is an iPhone 16 Pro in landscape at 3x, and
// every case runs with motion on because that is how it is played (#1965). Skia on SwiftShader at
// 3x draws about four frames a second, under every window's floor, so PERF_SKIA records at 1x.
test.use({ reducedMotion: "no-preference", deviceScaleFactor: SKIA ? 1 : 3 });

// A Playwright trace snapshots the whole document at every action, in the page being measured.
test.beforeEach(() => {
  const { trace, video } = test.info().project.use;
  const mode = (setting: unknown) => (typeof setting === "object" && setting !== null ? (setting as { mode?: string }).mode : setting);
  expect(mode(trace) ?? "off", "the recorder runs with Playwright's trace on, which costs the page it measures").toBe("off");
  expect(mode(video) ?? "off", "the recorder runs with Playwright's video on").toBe("off");
});

const PHONE_VIEWPORT = { width: 874, height: 402 };
/** Lighthouse's mobile CPU preset. */
const PHONE_CPU_RATE = 4;

const throttles = new WeakMap<Page, CDPSession>();

/** A `game:state` emit as socket.io frames it, with or without an ack id. */
const GAME_STATE_FRAME = /^42\d*\["game:state"/;

/** Whole four-bot rounds whose every move `bot-move-4x` times. */
const BOT_TIMING_ROUNDS = 20;

/** One session a page: a throttle is that session's own override, so a second session's would not replace it. */
async function throttleCpu(page: Page, rate: number): Promise<void> {
  const cdp = throttles.get(page) ?? (await page.context().newCDPSession(page));
  throttles.set(page, cdp);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
}

/**
 * Watches real presented frames via requestAnimationFrame, and long tasks via
 * PerformanceObserver, from now until `stop()`. rAF rather than a frame-timing
 * API because it is what every browser has, and it measures the thing that
 * matters here: whether the main thread got back in time to paint.
 */
async function startRecording(page: Page): Promise<{ stop(): Promise<FrameReport> }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const metrics = async () => {
    const { metrics: all } = await cdp.send("Performance.getMetrics");
    const of = (name: string) => all.find((m) => m.name === name)?.value ?? 0;
    return { at: Date.now(), task: of("TaskDuration"), script: of("ScriptDuration"), style: of("RecalcStyleDuration"), layout: of("LayoutDuration") };
  };
  if (SKIA) {
    await startRenderCounts(page);
    await page.evaluate(() => (window as unknown as { murlanTrace: { start(): void } }).murlanTrace.start());
  }
  const from = await metrics();
  await page.evaluate(() => {
    const rec = { times: [] as number[], longTasks: 0, longTaskMs: 0, running: true };
    (window as unknown as { __perfRec: typeof rec }).__perfRec = rec;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          rec.longTasks += 1;
          rec.longTaskMs += entry.duration;
        }
      }).observe({ entryTypes: ["longtask"] });
    } catch {
      // Not every engine exposes longtask; the frame intervals still stand.
    }
    const tick = (now: number) => {
      rec.times.push(now);
      if (rec.running) requestAnimationFrame(tick);
    };
    (window as unknown as { murlanRenderCounts?: { exempt(callback: object): void } }).murlanRenderCounts?.exempt(tick);
    requestAnimationFrame(tick);
  });

  return {
    stop: async () => {
      const to = await metrics();
      const seconds = (to.at - from.at) / 1000;
      const perS = (n: number | undefined) => +((n ?? 0) / seconds).toFixed(1);
      const msPerS = (key: "task" | "script" | "style" | "layout") => perS((to[key] - from[key]) * 1000);
      const cost = { taskMsPerS: msPerS("task"), scriptMsPerS: msPerS("script"), styleMsPerS: msPerS("style"), layoutMsPerS: msPerS("layout") };
      const render = SKIA ? await renderReport(page, perS) : {};
      const frames = await page.evaluate(() => {
        const rec = (window as unknown as {
          __perfRec: { times: number[]; longTasks: number; longTaskMs: number; running: boolean };
        }).__perfRec;
        rec.running = false;

        const sorted = rec.times
          .slice(1)
          .map((t, i) => t - rec.times[i]!)
          .sort((a, b) => a - b);
        const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
        const span = (rec.times[rec.times.length - 1]! - rec.times[0]!) / 1000;

        const transformed = [...document.querySelectorAll("*")].filter((el) => {
          const t = getComputedStyle(el).transform;
          return t && t !== "none";
        }).length;

        return {
          frames: sorted.length,
          fps: span > 0 ? +(sorted.length / span).toFixed(1) : 0,
          p50: +at(0.5).toFixed(2),
          p95: +at(0.95).toFixed(2),
          worst: +(sorted[sorted.length - 1] ?? 0).toFixed(2),
          janky: sorted.filter((ms) => ms > 33.4).length,
          longTasks: rec.longTasks,
          longTaskMs: +rec.longTaskMs.toFixed(1),
          transformed,
          domNodes: document.querySelectorAll("*").length,
        };
      });
      await cdp.detach();
      return { ...frames, ...cost, ...render };
    },
  };
}

async function renderReport(page: Page, perS: (n: number | undefined) => number): Promise<RenderReport> {
  const counts = await page.evaluate<RenderCounts>(TAKE_RENDER_COUNTS);
  const { felts, feltKs } = await page.evaluate(() => {
    const trace = (window as unknown as { murlanTrace: { frames: TraceFrame[]; stop(): void } }).murlanTrace;
    trace.stop();
    return { felts: [...new Set(trace.frames.map((f) => f.felt))], feltKs: [...new Set(trace.frames.map((f) => f.feltK))] };
  });
  return {
    feltFps: perS(counts.drewIn[COUNTED.felt]),
    particlesFps: perS(counts.drewIn[COUNTED.particles]),
    cardStylesPerS: perS(counts.styles.cards),
    loopsPerS: Object.fromEntries(Object.entries(counts.loops).map(([caller, n]) => [caller, perS(n)])),
    frameCallbacks: counts.frameCallbacks,
    felts,
    feltKs,
  };
}

/**
 * Elements one face card and one card back bring to the document: the subtree of the outermost
 * ancestor of its `card-box` that holds no other card, so the card's shadow and wrappers count.
 */
async function cardNodes(page: Page) {
  return page.evaluate(() => {
    const CARD = '[data-testid="card-box"], [data-testid="card-box-back"]';
    const own = (box: Element) => {
      let root = box;
      while (root.parentElement && root.parentElement.querySelectorAll(CARD).length === 1) root = root.parentElement;
      return root.querySelectorAll("*").length + 1;
    };
    const of = (testId: string) => {
      // The median: a lone card in a pile climbs into the pile's own wrappers.
      const sizes = [...document.querySelectorAll(`[data-testid="${testId}"]`)].map(own).sort((a, b) => a - b);
      return { count: sizes.length, nodes: sizes[Math.floor(sizes.length / 2)] ?? 0, smallest: sizes[0] ?? 0, largest: sizes.at(-1) ?? 0 };
    };
    return { face: of("card-box"), back: of("card-box-back"), domNodes: document.querySelectorAll("*").length };
  });
}

/** An element's type: the nearest `testID` that owns it, with the fans' gloss told apart from the gloss on a card. */
interface TypeCount {
  nodes: number;
  transformed: number;
  /** Running animations (CSS and Web Animations) targeting the type's elements. */
  animating: number;
  tags: Record<string, number>;
}

/** Types a played four-seat table always draws: a census that finds none of one has gone blind. */
const ROUND_TYPES = ["card-box", "card-box-back", "card-gloss", "card-gloss@fan", "air-mote"] as const;

/** One count of the document by type, run in the page. */
const CENSUS = (): { ms: number; types: Record<string, TypeCount> } => {
  const startedAt = performance.now();
  const typeOf = (el: Element): string => {
    const owner = el.closest("[data-testid]");
    if (!owner) return "(no testID)";
    const id = owner.getAttribute("data-testid")!;
    return id === "card-gloss" && !owner.closest('[data-testid^="card-box"]') ? "card-gloss@fan" : id;
  };
  const types: Record<string, TypeCount> = {};
  const of = (el: Element) => (types[typeOf(el)] ??= { nodes: 0, transformed: 0, animating: 0, tags: {} });
  for (const el of document.querySelectorAll("*")) {
    const count = of(el);
    const tag = el.tagName.toLowerCase();
    count.nodes += 1;
    count.tags[tag] = (count.tags[tag] ?? 0) + 1;
    const transform = getComputedStyle(el).transform;
    if (transform && transform !== "none") count.transformed += 1;
  }
  for (const animation of document.getAnimations()) {
    const target = (animation.effect as KeyframeEffect | null)?.target;
    if (target && animation.playState === "running") of(target).animating += 1;
  }
  return { ms: performance.now() - startedAt, types };
};

const CENSUS_EVERY_MS = 10_000;

/**
 * Counts the document by type every `CENSUS_EVERY_MS` while `during` runs, and keeps each type's
 * highest reading of each count (its tags from the sample with the most of its elements). Types
 * that never reach ten elements and never move are folded into `(rest)`.
 */
async function sampleCensus(
  page: Page,
  during: () => Promise<void>
): Promise<{ samples: number; censusMs: number; types: Record<string, TypeCount> }> {
  const peak: Record<string, TypeCount> = {};
  let samples = 0;
  let censusMs = 0;
  let running = true;
  const sampling = (async () => {
    while (running) {
      const census = await page.evaluate(CENSUS).catch(() => null);
      if (census) {
        samples += 1;
        censusMs += census.ms;
        for (const [type, count] of Object.entries(census.types)) {
          const top = (peak[type] ??= { nodes: 0, transformed: 0, animating: 0, tags: {} });
          if (count.nodes > top.nodes) top.tags = count.tags;
          top.nodes = Math.max(top.nodes, count.nodes);
          top.transformed = Math.max(top.transformed, count.transformed);
          top.animating = Math.max(top.animating, count.animating);
        }
      }
      // fixed wait on purpose: the census samples a round in progress at a steady rate
      if (running) await page.waitForTimeout(CENSUS_EVERY_MS).catch(() => {});
    }
  })();
  try {
    await during();
  } finally {
    running = false;
    await sampling;
  }
  const types: Record<string, TypeCount> = {};
  const rest: TypeCount = { nodes: 0, transformed: 0, animating: 0, tags: {} };
  for (const [type, count] of Object.entries(peak).sort((a, b) => b[1].nodes - a[1].nodes)) {
    if (count.nodes >= 10 || count.transformed > 0 || count.animating > 0 || (ROUND_TYPES as readonly string[]).includes(type)) types[type] = count;
    else rest.nodes += count.nodes;
  }
  return { samples, censusMs: Math.round(censusMs), types: { ...types, "(rest)": rest } };
}

/**
 * `PERF_HIDE=<name>` takes one suspect out of the table with `display: none` in every other
 * `ABLATION_WINDOW_MS` of the round, so the windows with it and without it share the machine's load
 * (docs/WEB-PERF.md § What a round's time is spent on, with the design's untested biases).
 */
const HIDEABLE = {
  fanGloss: '[data-testid="card-gloss"]:not([data-testid^="card-box"] *)',
  cardGloss: '[data-testid^="card-box"] [data-testid="card-gloss"]',
  motes: '[data-testid="air-mote"]',
  /** Hides nothing: what the alternation reads with no suspect in it. */
  control: '[data-testid="perf-hides-nothing"]',
} as const;

const ABLATION_WINDOW_MS = 10_000;

interface AblationWindows {
  seconds: number;
  fps: number;
  longTaskMsPerS: number;
}

/** Starts the alternation `PERF_HIDE` names, if it names one; `stop()` reads both kinds of window. */
async function alternateHidden(page: Page): Promise<{ hidden: string; stop(): Promise<Record<"shown" | "hidden", AblationWindows> | null> }> {
  const name = process.env.PERF_HIDE;
  if (!name) return { hidden: "none", stop: async () => null };
  const selector = HIDEABLE[name as keyof typeof HIDEABLE];
  if (!selector) throw new Error(`PERF_HIDE=${name} names nothing to hide; one of ${Object.keys(HIDEABLE).join(", ")}`);
  await page.evaluate(
    ({ css, windowMs }) => {
      const style = document.createElement("style");
      style.textContent = css;
      document.head.append(style);
      const rec = { switches: [{ at: performance.now(), hidden: true }], frames: [] as number[], long: [] as [number, number][], running: true };
      (window as unknown as { __ablation: typeof rec }).__ablation = rec;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) rec.long.push([e.startTime, e.duration]);
      }).observe({ entryTypes: ["longtask"] });
      const tick = (now: number) => {
        rec.frames.push(now);
        if (rec.running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const flip = () => {
        if (!rec.running) return;
        style.disabled = !style.disabled;
        rec.switches.push({ at: performance.now(), hidden: !style.disabled });
        setTimeout(flip, windowMs);
      };
      setTimeout(flip, windowMs);
    },
    { css: `${selector} { display: none !important; }`, windowMs: ABLATION_WINDOW_MS }
  );
  return {
    hidden: name,
    stop: () =>
      page.evaluate(() => {
        const rec = (window as unknown as {
          __ablation: { switches: { at: number; hidden: boolean }[]; frames: number[]; long: [number, number][]; running: boolean };
        }).__ablation;
        rec.running = false;
        const end = performance.now();
        const sum = { shown: { ms: 0, frames: 0, long: 0 }, hidden: { ms: 0, frames: 0, long: 0 } };
        rec.switches.forEach((s, i) => {
          const until = rec.switches[i + 1]?.at ?? end;
          const into = sum[s.hidden ? "hidden" : "shown"];
          into.ms += until - s.at;
          into.frames += rec.frames.filter((t) => t >= s.at && t < until).length;
          into.long += rec.long.filter(([t]) => t >= s.at && t < until).reduce((n, [, d]) => n + d, 0);
        });
        const read = (w: { ms: number; frames: number; long: number }) => ({
          seconds: +(w.ms / 1000).toFixed(1),
          fps: +((w.frames * 1000) / w.ms).toFixed(1),
          longTaskMsPerS: +((w.long * 1000) / w.ms).toFixed(0),
        });
        return { shown: read(sum.shown), hidden: read(sum.hidden) };
      }),
  };
}

/** The round's stretch the cause split traces: from past the deal, for long enough to hold many throws. */
const TRACE_AFTER_MS = 20_000;
const TRACE_MS = 30_000;

/** `toplevel` brings the tasks themselves, so a long task's time is found from the task, not its parts. */
const CAUSE_CATEGORIES = ["toplevel", "devtools.timeline", "disabled-by-default-devtools.timeline"].join(",");

/** A painted layer's owner, by the census's typing; `gone` once the element has left the document. */
async function typeOfNode(cdp: CDPSession, backendNodeId: number): Promise<string> {
  try {
    const { object } = await cdp.send("DOM.resolveNode", { backendNodeId });
    const { result } = await cdp.send("Runtime.callFunctionOn", {
      objectId: object.objectId!,
      returnByValue: true,
      functionDeclaration: `function () {
        const el = this.nodeType === 1 ? this : this.parentElement;
        const owner = el && el.closest("[data-testid]");
        if (!owner) return el ? "(no testID) " + el.tagName.toLowerCase() : "(document)";
        const id = owner.getAttribute("data-testid");
        return id === "card-gloss" && !owner.closest('[data-testid^="card-box"]') ? "card-gloss@fan" : id;
      }`,
    });
    return String(result.value);
  } catch {
    return "gone";
  }
}

async function record(page: Page, ms: number): Promise<FrameReport> {
  const recording = await startRecording(page);
  // fixed wait on purpose: the window is the measurement
  await page.waitForTimeout(ms);
  return recording.stop();
}

/** What a resting table costs, per second over one window. */
interface RestReport {
  taskMsPerS: number;
  scriptMsPerS: number;
  recalcPerS: number;
  mainFramesPerS: number;
  drawnFramesPerS: number;
  beginFramesPerS: number;
  timersPerS: number;
  rafPerS: number;
  gpuMsPerS: number;
  cpuMsPerS: number;
  running: number;
  heapMB: number;
}

/** Per-second cost of a table left alone for `ms`, on the figures § 5 of the plan lists. */
async function restCost(page: Page, ms: number): Promise<RestReport & { histogram: Record<string, number> }> {
  const cdp = await page.context().newCDPSession(page);
  const browserCdp = await page.context().browser()!.newBrowserCDPSession();
  await cdp.send("Performance.enable");
  const metrics = async () => {
    const { metrics: all } = await cdp.send("Performance.getMetrics");
    const of = (name: string) => all.find((m) => m.name === name)?.value ?? 0;
    return { task: of("TaskDuration"), script: of("ScriptDuration"), recalc: of("RecalcStyleCount") };
  };
  const cpu = async () => {
    const { processInfo } = await browserCdp.send("SystemInfo.getProcessInfo");
    return { gpu: processInfo.filter((p) => p.type === "GPU").reduce((n, p) => n + p.cpuTime, 0), all: processInfo.reduce((n, p) => n + p.cpuTime, 0) };
  };
  let from!: Awaited<ReturnType<typeof metrics>> & { gpu: number; all: number };
  let to!: typeof from;
  const { events, cdp: traceCdp } = await traced(page, async () => {
    await page.evaluate(() => performance.mark("rest-start"));
    from = { ...(await metrics()), ...(await cpu()) };
    // fixed wait on purpose: the window is the measurement
    await page.waitForTimeout(ms);
    to = { ...(await metrics()), ...(await cpu()) };
    await page.evaluate(() => performance.mark("rest-end"));
  });
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
  const heap = await cdp.send("Runtime.getHeapUsage");
  await Promise.all([cdp.detach(), browserCdp.detach(), traceCdp.detach()]);

  const at = (name: string) => events.find((e) => e.name === name)?.ts ?? 0;
  const [t0, t1] = [at("rest-start"), at("rest-end")];
  const inWindow = events.filter((e) => e.ts >= t0 && e.ts <= t1);
  const histogram: Record<string, number> = {};
  for (const e of inWindow) histogram[e.name] = (histogram[e.name] ?? 0) + 1;
  const seconds = ms / 1000;
  const perS = (n: number) => +(n / seconds).toFixed(1);
  const count = (...names: string[]) => names.reduce((n, name) => n + (histogram[name] ?? 0), 0);
  return {
    taskMsPerS: perS((to.task - from.task) * 1000),
    scriptMsPerS: perS((to.script - from.script) * 1000),
    recalcPerS: perS(to.recalc - from.recalc),
    mainFramesPerS: perS(count("BeginMainThreadFrame")),
    drawnFramesPerS: perS(count("DrawFrame")),
    beginFramesPerS: perS(count("BeginFrame")),
    timersPerS: perS(count("TimerFire")),
    rafPerS: perS(count("FireAnimationFrame")),
    gpuMsPerS: perS((to.gpu - from.gpu) * 1000),
    cpuMsPerS: perS((to.all - from.all) * 1000),
    running,
    heapMB: +(heap.usedSize / 2 ** 20).toFixed(1),
    histogram: Object.fromEntries(Object.entries(histogram).filter(([, n]) => n > seconds)),
  };
}

/** What a 3 s trace at rest shows requesting animation frames, by the function that asked. The wrapper goes in before the page loads. */
const RAF_OWNERS = () => {
  const w = window as unknown as { __rafOwners: Record<string, number> };
  w.__rafOwners = {};
  const request = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => {
    const frames = (new Error().stack ?? "").split("\n").slice(2, 4).map((l) => l.trim().replace(/^at /, "").slice(0, 110));
    const key = frames.join(" < ");
    w.__rafOwners[key] = (w.__rafOwners[key] ?? 0) + 1;
    return request(callback);
  };
};

/** The viewer holds the lead or the turn: nothing but ambient motion is running. */
async function waitForViewerTurn(page: Page): Promise<void> {
  await page
    .locator(`${TABLE}[${TABLE_STATE}^="${YOUR_TURN_PREFIX}"]`)
    .waitFor({ timeout: 120_000 });
  // fixed wait on purpose: the turn's own entrance has to finish before ambient motion is all that runs
  await page.waitForTimeout(1_000);
}

/** Under PERF_SKIA, waits for the Skia felt; a window it recorded must have drawn that felt alone. */
async function skiaFelt(page: Page): Promise<void> {
  if (SKIA) await untilSkiaFelt(page, 120_000);
}

function expectSkia(report: FrameReport, what: string): void {
  if (SKIA) expect(report.felts, `the felts the trace saw through ${what}`).toEqual(["skia"]);
}

/**
 * One deal and one lead whose bot replies no draw of the bots' changes, so every run of the turn
 * cases records the same game. The save has no opening (no 3♠ gate, no start reason): the viewer
 * leads at once, on a table that deals the hands in because nobody has played into it. Seeding
 * `Math.random` cannot do it: on a production build the particles draw from it every frame, so a
 * bot's draw depends on the frame rate being measured.
 */
const TURN_SAVE = offlineSave({ seats: 4, fresh: true, holding: dealCards(4, 0, rng(12).source).hands.map((h) => h.map((c) => c.id)) });
const TURN_LEAD = ["J_clubs", "J_diamonds"];

/** The bots' replies to the seeded lead, failing unless eleven draws of theirs agree on them. */
function seededReplies(): { moves: string[]; after: GameState } {
  const led = applyMove(TURN_SAVE.gameState, 0, { kind: "play", cardIds: TURN_LEAD });
  if (!led.ok) throw new Error(`the seeded lead is refused: ${led.code}`);
  const draws = [() => 0, () => 0.99999, () => 0.5, ...Array.from({ length: 8 }, (_, i) => mulberry32(i + 1))];
  const replies = draws.map((random) => botReplies(led.state, random));
  expect(new Set(replies.map((r) => r.moves.join(" "))), "the bots' replies depend on their draws").toHaveProperty("size", 1);
  const seeded = replies[0]!;
  expect(seeded.moves.filter((m) => !m.endsWith(":pass")), `the bots only pass, so the turn throws nothing back: ${seeded.moves.join(" ")}`).not.toHaveLength(0);
  expect(actingSeat(seeded.after), "the replies do not come back round to the viewer").toBe(0);
  return seeded;
}

function botReplies(state: GameState, random: () => number): { moves: string[]; after: GameState } {
  const moves: string[] = [];
  for (let i = 0; i < 20 && !state.roundOver && state.players[actingSeat(state)]!.type === "bot"; i++) {
    const seat = actingSeat(state);
    const next = offlineBotMove(state, random);
    if (!next) break;
    moves.push(next.move.kind === "play" ? `${seat}:${next.move.combo.cards.map((c) => c.id).join("+")}` : `${seat}:pass`);
    state = next.state;
  }
  return { moves, after: state };
}

/**
 * Pressed at a point rather than through `tap`: `tap` waits for two identical frames, and with motion
 * on, a selection keeps the hand and GIOCA moving for longer than its wait on SwiftShader's Skia. A
 * card is pressed near its left edge, the strip the fan leaves uncovered. Returns once the played
 * cards have left the hand.
 */
async function playCards(page: Page, ids: string[]): Promise<void> {
  const inHand = cards(ids).map((card) => page.locator(`${HAND_CARDS}${labelSelector(cardLabel(card))}`));
  for (const [i, card] of inHand.entries()) {
    expect(await toggle(page, card, { fx: 0.1, fy: 0.3 }), `${ids[i]} was not selected`).toBe(true);
  }
  await tapAt(page, legalGioca(page), { fx: 0.5, fy: 0.5 });
  for (const [i, card] of inHand.entries()) await expect(card, `GIOCA did not play ${ids[i]}`).toHaveCount(0, { timeout: 10_000 });
}

/** Each seat's hand size as the table's state sentence names it, in seat order. */
async function seatHandCounts(page: Page): Promise<(number | null)[]> {
  const desc = (await page.locator(TABLE).getAttribute(TABLE_STATE)) ?? "";
  return TURN_SAVE.gameState.players.map((p, seat) => {
    const count = desc.match(seat === 0 ? /Hai (\d+) cart/ : new RegExp(`${p.name} ha (\\d+) cart`))?.[1];
    return count === undefined ? null : Number(count);
  });
}

/** After the seeded turn: the viewer's turn again, every seat holding what the engine says it does. */
async function expectSeededGame(page: Page, { moves, after }: { moves: string[]; after: GameState }): Promise<void> {
  await waitForViewerTurn(page);
  expect(await seatHandCounts(page), `the table played another game than ${moves.join(" ")}`).toEqual(
    after.players.map((p) => p.hand.length)
  );
}

/** One printed line of figures, with the load average it was taken at (rule 51). */
function perfLine(name: string, figures: object): void {
  console.log(`[web-perf] ${name} ${JSON.stringify({ ...figures, load: +loadavg()[0]!.toFixed(2) })}`);
}

test.describe("web frame performance", () => {
  test.beforeEach(async ({ page }) => {
    if (!SKIA) return;
    await countRenders(page);
    await skiaOnSoftware(page);
  });

  test("records a baseline through the deal and the first plays", async ({ page, baseURL }) => {
    test.setTimeout(3 * 60_000);

    await page.setViewportSize(PHONE_VIEWPORT);
    const warm = SKIA ? page.waitForResponse((r) => r.url().endsWith("canvaskit.wasm"), { timeout: 30_000 }).catch(() => null) : null;
    await openApp(page, baseURL!);
    await warm;
    // Recording starts on the click that begins the game, not after the table
    // has settled: the deal is the burst worth measuring, and waiting for the
    // table first is waiting for the burst to be over. An earlier draft of this
    // did exactly that and reported a flat 60fps with no jank at all.
    await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all" });
    const deal = await record(page, 3_000);
    await page.locator(TABLE).waitFor({ timeout: 60_000 });

    // Then a settled table, as the control. The difference between the two is
    // the cost of the animation rather than the cost of the page.
    await page.waitForTimeout(2_000);
    await skiaFelt(page);
    const idle = await record(page, 2_000);
    const nodes = await cardNodes(page);

    perfLine("deal", deal);
    perfLine("idle", idle);
    perfLine("card-nodes", nodes);
    expectSkia(idle, "the settled table");
    expect(nodes.face.count, "no face card was found to count").toBeGreaterThan(0);
    expect(nodes.back.count, "no card back was found to count").toBeGreaterThan(0);

    // The only assertions are anti-vacuity ones. A threshold here would be the
    // flaky gate this was explicitly not to become — the numbers above are the
    // deliverable, compared by hand against docs/WEB-PERF.md.
    expect(deal.frames, "no frames were observed, so nothing was measured").toBeGreaterThan(30);
    expect(idle.frames, "no frames were observed on the settled table").toBeGreaterThan(20);
    expect(deal.domNodes, "the table never rendered").toBeGreaterThan(100);
  });

  // The deal is a burst the player watches; a drag is a burst the player's own
  // finger drives, and the only one where a dropped frame lands under the thumb
  // that caused it. It is also the one place the gesture crosses to the JS
  // thread while it runs, so it is where a hop that fires per frame shows up.
  test("records a drag across the hand fan", async ({ page, baseURL }) => {
    test.setTimeout(3 * 60_000);

    // A real landscape phone, the orientation the game locks to.
    await page.setViewportSize({ width: 844, height: 390 });
    await openSeededGame(page, baseURL!, 4);
    await page.locator(TABLE).waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1_500);
    await skiaFelt(page);

    const cards = await page.locator(HAND_CARDS).all();
    const boxes = (await Promise.all(cards.map((c) => c.boundingBox())))
      .filter((b): b is NonNullable<typeof b> => b !== null)
      .sort((a, b) => a.x - b.x);
    expect(boxes.length, "the seeded hand rendered no cards").toBeGreaterThan(4);

    const labelsNow = async () => {
      const found = await page.locator(HAND_CARDS).all();
      const withX = await Promise.all(
        found.map(async (c) => ({
          label: await c.getAttribute("aria-label"),
          box: await c.boundingBox(),
        }))
      );
      return withX
        .filter((c) => c.label !== null && c.box !== null)
        .sort((a, b) => a.box!.x - b.box!.x)
        .map((c) => c.label!);
    };

    const before = await labelsNow();
    const first = boxes[0]!;
    const last = boxes[boxes.length - 1]!;
    const fromX = first.x + first.width / 2;
    const toX = last.x + last.width;
    const y = first.y + first.height / 2;

    // The hold is a stationary finger, so it is spent BEFORE the recorder
    // starts: 800ms of pointer-down inside the window would be 800ms of idle
    // table averaged into the drag's own p50.
    await page.mouse.move(fromX, y);
    await page.mouse.down();
    await page.waitForTimeout(PAST_HOLD_MS);

    // `mouse.move(..., { steps: n })` dispatches every step back to back, so the
    // whole traversal lands in tens of milliseconds and the window it was meant
    // to fill stays idle. A finger arrives about once a frame; this paces the
    // moves to match, so the recorded frames are frames the gesture had to
    // answer.
    const STEP_MS = 16;
    const STEPS = 90;
    const recording = record(page, STEP_MS * STEPS);
    for (let i = 1; i <= STEPS; i++) {
      await page.mouse.move(fromX + ((toX - fromX) * i) / STEPS, y);
      await page.waitForTimeout(STEP_MS);
    }
    const drag = await recording;
    await page.mouse.up();
    await page.waitForTimeout(500);

    perfLine("drag", drag);

    // A number labelled `drag` that no drag produced is worse than no number:
    // every threshold below is satisfied by a table nobody touched.
    const after = await labelsNow();
    expect(after, "the hand lost or gained a card during the drag").toHaveLength(before.length);
    expect(
      after,
      `the pointer went down and up without moving a card, so the recording above is of an idle table: ${after.join(", ")}`
    ).not.toEqual(before);
    expect(drag.frames, `the drag drew no more frames than ${SKIA ? "Skia's" : "the fallback's"} floor`).toBeGreaterThan(DRAG_FRAMES_FLOOR);
    expectSkia(drag, "the drag");
    expect(drag.domNodes, "the table never rendered").toBeGreaterThan(100);
  });

  test.describe("on the seeded game", () => {
    let seeded: { moves: string[]; after: GameState };
    test.beforeAll(() => {
      seeded = seededReplies();
    });

    // The phone's CPU is the budget a desktop run hides: the same table that holds 60fps at 1x
    // is a fraction of that at 4x, and the owner plays it on the phone.
    test("records a settled table and a turn at phone speed", async ({ page, baseURL }) => {
      test.setTimeout(3 * 60_000);

      await page.setViewportSize(PHONE_VIEWPORT);
      await throttleCpu(page, PHONE_CPU_RATE);
      await resumeSaved(page, baseURL!, TURN_SAVE);
      await waitForViewerTurn(page);
      await skiaFelt(page);
      const settled4x = await record(page, 4_000);

      perfLine("idle-4x", settled4x);
      expect(settled4x.frames, "no frames were observed on the throttled table").toBeGreaterThan(5);
      expect(settled4x.domNodes, "the table never rendered").toBeGreaterThan(100);
      expectSkia(settled4x, "the settled table");

      // The viewer's lead: the throw and its landing, the lamp's glide and the bots' replies behind
      // it. Selected at full speed: GIOCA's legal label is waited for, and a slow table outruns the wait.
      await throttleCpu(page, 1);
      await playCards(page, TURN_LEAD);
      await throttleCpu(page, PHONE_CPU_RATE);
      const turn4x = await record(page, 2_500);
      perfLine("turn-4x", turn4x);
      expect(turn4x.frames, "no frames were observed through the turn").toBeGreaterThan(5);
      expectSkia(turn4x, "the turn");

      await expectSeededGame(page, seeded);
    });

    // The owner's 3x, where the felt's own k passes FELT_K_CAP and the weave's
    // visibility is capped. SwiftShader rasterises it on the CPU: its figures compare runs of this
    // case with each other, never with a phone's GPU.
    test.describe("at the owner's pixel ratio", () => {
      test.use({ deviceScaleFactor: 3 });

      test("records the Skia felt past its cap", async ({ page, baseURL }) => {
        test.skip(!SKIA, "the Skia felt draws only under PERF_SKIA; without it every case already runs at 3x");
        test.setTimeout(3 * 60_000);

        await page.setViewportSize(PHONE_VIEWPORT);
        await resumeSaved(page, baseURL!, TURN_SAVE);
        await waitForViewerTurn(page);
        await skiaFelt(page);

        const idle = await record(page, 4_000);
        perfLine("idle-dpr3", idle);
        const ks = idle.feltKs ?? [];
        expect(ks.length, `the felt reported no single k through the window: ${ks.join(", ")}`).toBe(1);
        expect(ks[0], "the felt's own k does not pass its cap, so the cap is not what this records").toBeGreaterThan(FELT_K_CAP);
        expectSkia(idle, "the settled table at 3x");
        expect(idle.frames, "no frames were observed on the table at 3x").toBeGreaterThan(5);
        expect(idle.domNodes, "the table never rendered").toBeGreaterThan(100);

        await playCards(page, TURN_LEAD);
        const turn = await record(page, 2_500);
        perfLine("turn-dpr3", turn);
        expectSkia(turn, "the turn at 3x");
        expect(turn.feltFps, "the felt never drew through the turn, so nothing past its cap was measured").toBeGreaterThan(0);

        await expectSeededGame(page, seeded);
      });
    });
  });

  // One round from the click to the result, the recorder running throughout: the deal, every
  // throw, the bots' replies and the settle between them, which no fixed window covers.
  // `transformed` and `domNodes` are sampled at its end, on the result screen.
  test("records a full round at phone speed", async ({ page, baseURL }) => {
    test.setTimeout(15 * 60_000);

    await page.setViewportSize(PHONE_VIEWPORT);
    await openApp(page, baseURL!);
    await throttleCpu(page, PHONE_CPU_RATE);
    await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all", format: "single" });
    const recording = await startRecording(page);
    const ablation = await alternateHidden(page);
    await driveGameToCompletion(page, {
      isFinished: (p) => p.getByTestId("btn-home").isVisible(),
      maxTotalMs: 12 * 60_000,
      stallMs: 60_000,
    });
    const windows = await ablation.stop();
    const round = await recording.stop();

    perfLine("round-4x", round);
    if (windows) {
      perfLine("round-4x-ablation", { suspect: ablation.hidden, ...windows });
      expect(Math.min(windows.shown.seconds, windows.hidden.seconds), "the round never ran a whole window each way").toBeGreaterThan(ABLATION_WINDOW_MS / 1000);
    }
    expect(round.frames, "no frames were observed through the round").toBeGreaterThan(100);
  });

  // The table `round-4x` plays, counted by element type while it is played. A round of its own: a
  // census reads every element's computed style, a long task at 4x, so it never runs inside a
  // window that is timed.
  test("counts a round's table by element type at phone speed", async ({ page, baseURL }) => {
    test.setTimeout(15 * 60_000);

    await page.setViewportSize(PHONE_VIEWPORT);
    await openApp(page, baseURL!);
    await throttleCpu(page, PHONE_CPU_RATE);
    await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all", format: "single" });
    const census = await sampleCensus(page, () =>
      driveGameToCompletion(page, {
        isFinished: (p) => p.getByTestId("btn-home").isVisible(),
        maxTotalMs: 12 * 60_000,
        stallMs: 60_000,
      })
    );

    perfLine("round-4x-types", census);
    for (const type of ROUND_TYPES) expect(census.types[type]?.nodes ?? 0, `the census counted no ${type} through the round`).toBeGreaterThan(0);
  });

  // What Reanimated's web CSS path costs in `CSSStyleSheet.insertRule` on its own stylesheet (`ReanimatedCSSStyleTag`), in a round of its own: its calls, their own time,
  // and how many were a `@keyframes` already inserted (a keyframes object rebuilt per render).
  test("counts the stylesheet's insertRule calls through a round at phone speed", async ({ page, baseURL }) => {
    test.setTimeout(15 * 60_000);

    await page.addInitScript(() => {
      const probe = { inserts: 0, deletes: 0, ms: 0, keyframes: 0, names: new Set<string>(), styleElements: 0 };
      (window as unknown as { __insertRule: typeof probe }).__insertRule = probe;
      const reanimated = (sheet: CSSStyleSheet) => (sheet.ownerNode as Element | null)?.id === "ReanimatedCSSStyleTag";
      const insert = CSSStyleSheet.prototype.insertRule;
      CSSStyleSheet.prototype.insertRule = function (this: CSSStyleSheet, rule: string, index?: number) {
        if (!reanimated(this)) return insert.call(this, rule, index);
        const insertBegan = performance.now();
        const at = insert.call(this, rule, index);
        probe.ms += performance.now() - insertBegan;
        probe.inserts++;
        const name = /^@keyframes\s+("[^"]*"|[^\s{]+)/.exec(rule)?.[1];
        if (name !== undefined) {
          probe.keyframes++;
          probe.names.add(name);
        }
        return at;
      };
      const remove = CSSStyleSheet.prototype.deleteRule;
      CSSStyleSheet.prototype.deleteRule = function (this: CSSStyleSheet, index: number) {
        if (reanimated(this)) probe.deletes++;
        return remove.call(this, index);
      };
      const appended = Node.prototype.appendChild;
      Node.prototype.appendChild = function <T extends Node>(this: Node, node: T): T {
        if (node instanceof HTMLStyleElement) probe.styleElements++;
        return appended.call(this, node) as T;
      };
    });
    await page.setViewportSize(PHONE_VIEWPORT);
    await openApp(page, baseURL!);
    await throttleCpu(page, PHONE_CPU_RATE);
    await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all", format: "single" });
    const roundBegan = Date.now();
    await driveGameToCompletion(page, {
      isFinished: (p) => p.getByTestId("btn-home").isVisible(),
      maxTotalMs: 12 * 60_000,
      stallMs: 60_000,
    });
    const roundSecs = (Date.now() - roundBegan) / 1000;
    const probe = await page.evaluate(() => {
      const p = (window as unknown as { __insertRule: { inserts: number; deletes: number; ms: number; keyframes: number; names: Set<string>; styleElements: number } }).__insertRule;
      return { inserts: p.inserts, deletes: p.deletes, ms: p.ms, keyframes: p.keyframes, distinctKeyframes: p.names.size, styleElements: p.styleElements };
    });
    perfLine("round-4x-insertRule", {
      seconds: +roundSecs.toFixed(1),
      ...probe,
      ms: +probe.ms.toFixed(1),
      insertMsPerS: +(probe.ms / roundSecs).toFixed(2),
      repeatedKeyframes: probe.keyframes - probe.distinctKeyframes,
    });
    expect(probe.keyframes, "no @keyframes reached Reanimated's own stylesheet (domUtils.ts), so the probe is not on its path").toBeGreaterThan(0);
  });

  // Where a stretch of the round spends the main thread, split by cause: the part of `round-4x`'s
  // task time `Performance.getMetrics` leaves whole. The trace costs the page it measures, so this
  // window's own frame figures are not comparable with `round-4x`'s.
  test("splits a stretch of a round's main-thread time by cause at phone speed", async ({ page, baseURL }) => {
    test.setTimeout(15 * 60_000);

    await page.setViewportSize(PHONE_VIEWPORT);
    await openApp(page, baseURL!);
    await throttleCpu(page, PHONE_CPU_RATE);
    await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all", format: "single" });
    let traceDone = false;
    const driving = driveGameToCompletion(page, {
      isFinished: async (p) => traceDone || (await p.getByTestId("btn-home").isVisible()),
      maxTotalMs: 12 * 60_000,
      stallMs: 60_000,
    });
    try {
      // fixed wait on purpose: past the deal, into the throws and the bots' replies
      await page.waitForTimeout(TRACE_AFTER_MS);
      const { events, cdp } = await traced<RawTraceEvent>(
        page,
        // fixed wait on purpose: the window is the measurement
        () => page.waitForTimeout(TRACE_MS),
        CAUSE_CATEGORIES
      );
      const causes = taskCauses(events);
      const paintByType: Record<string, number> = {};
      for (const [node, ms] of causes.paintByNode) {
        const type = await typeOfNode(cdp, node);
        paintByType[type] = (paintByType[type] ?? 0) + ms;
      }
      await cdp.detach();
      const perS = (byCause: Record<Cause, number>) => Object.fromEntries(CAUSES.map((c) => [c, +(byCause[c] / (TRACE_MS / 1000)).toFixed(1)]));
      perfLine("round-4x-causes", {
        seconds: TRACE_MS / 1000,
        longTasks: causes.longTasks,
        longMsPerS: perS(causes.long),
        allMsPerS: perS(causes.all),
        paintMsPerSByType: Object.fromEntries(
          Object.entries(paintByType)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 12)
            .map(([type, ms]) => [type, +(ms / (TRACE_MS / 1000)).toFixed(1)])
        ),
      });
      for (const cause of ["script", "style", "paint"] as const) expect(causes.all[cause], `the trace saw no ${cause} on the main thread`).toBeGreaterThan(0);
    } finally {
      traceDone = true;
      await driving;
    }
  });

  test("times the bot's move choice at phone speed", async ({ page }) => {
    test.setTimeout(5 * 60_000);
    const { outputFiles } = await build({
      entryPoints: [path.resolve(__dirname, "helpers/botMoveTiming.ts")],
      globalName: "murlanBotTiming",
      bundle: true,
      format: "iife",
      platform: "browser",
      write: false,
    });
    await page.setContent("<!doctype html><title>bot move timing</title>");
    await page.addScriptTag({ content: outputFiles[0]!.text });
    await throttleCpu(page, PHONE_CPU_RATE);
    const ms = await page.evaluate(
      (rounds) => (globalThis as unknown as { murlanBotTiming: { timeBotMoves: typeof timeBotMoves } }).murlanBotTiming.timeBotMoves(rounds),
      BOT_TIMING_ROUNDS
    );
    expect(ms.length, "no bot move was timed").toBeGreaterThan(BOT_TIMING_ROUNDS * 20);
    const sorted = [...ms].sort((a, b) => a - b);
    const at = (q: number) => +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!.toFixed(2);
    perfLine("bot-move-4x", { moves: ms.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), worst: at(1), over16ms: ms.filter((t) => t > 16.7).length });
  });

  test("records a settled online table", async ({ browser, baseURL }) => {
    test.setTimeout(3 * 60_000);
    const stateFrames = new Map<Page, number[]>();
    const table = await openOnlineTable(browser, baseURL!, {
      playerCount: 2,
      gameMode: "free_for_all",
      viewport: { width: 844, height: 390 },
      deviceScaleFactor: SKIA ? 1 : 3,
      motion: true,
      prepare: async (seat) => {
        const sizes: number[] = [];
        stateFrames.set(seat, sizes);
        seat.on("websocket", (ws) =>
          ws.on("framereceived", ({ payload }) => void (GAME_STATE_FRAME.test(String(payload)) && sizes.push(Buffer.byteLength(payload))))
        );
        if (!SKIA) return;
        await countRenders(seat);
        await skiaOnSoftware(seat);
      },
    });
    try {
      await table.page.waitForTimeout(2_000);
      await skiaFelt(table.page);
      const onlineIdle = await record(table.page, 2_000);
      perfLine("online-idle", onlineIdle);
      const sizes = stateFrames.get(table.page) ?? [];
      expect(sizes.length, "the viewer received no game:state frame").toBeGreaterThan(0);
      perfLine("game-state-bytes", {
        events: sizes.length,
        mean: Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length),
        smallest: Math.min(...sizes),
        largest: Math.max(...sizes),
      });
      expectSkia(onlineIdle, "the settled online table");
      expect(onlineIdle.frames, "no frames were observed on the online table").toBeGreaterThan(20);
      expect(onlineIdle.domNodes, "the table never rendered").toBeGreaterThan(100);
    } finally {
      await table.close();
    }
  });

  // Rule 49: a counter that cannot see a loop reports a table at rest whatever it runs. The loop here is
  // planted, requested from this spec's own function and as a real Reanimated frame callback, and
  // released again: the counts must show it and then lose it.
  test("the render counter sees a loop it is planted and loses it when it is released", async ({ page, baseURL }) => {
    test.setTimeout(3 * 60_000);
    // The counter wraps requestAnimationFrame when the app installs `murlanTrace`, which only an e2e build does.
    test.skip(!!process.env.PERF_URL, "a production export carries no trace for the counter to wrap");
    if (!SKIA) await countRenders(page);
    await page.setViewportSize(PHONE_VIEWPORT);
    await openApp(page, baseURL!);
    await startOfflineGame(page, { playerCount: 4, gameMode: "free_for_all" });
    await waitForViewerTurn(page);
    await startRenderCounts(page);

    const planted = (): Promise<RenderCounts> =>
      page.evaluate(async () => {
        const counter = (window as unknown as { murlanRenderCounts: { take(): never; exempt(callback: object): void } }).murlanRenderCounts;
        for (let frame = 0; frame < 40; frame++) {
          await new Promise<void>((resolve) => {
            const done = () => resolve();
            counter.exempt(done);
            requestAnimationFrame(done);
          });
        }
        return counter.take();
      });
    const plantedLoops = (counts: RenderCounts) =>
      Object.entries(counts.loops).filter(([caller]) => caller.includes("plantedLoop")).reduce((n, [, count]) => n + count, 0);

    const atRest = await planted();
    perfLine("loops-at-rest", { loops: atRest.loops, frameCallbacks: atRest.frameCallbacks });
    expect(plantedLoops(atRest), "the loop is not planted yet").toBe(0);

    await page.evaluate(() => {
      const w = window as unknown as {
        plantedOn: boolean;
        plantedLoop(): void;
        _frameCallbackRegistry: { registerFrameCallback(cb: () => void, id: number): void; manageStateFrameCallback(id: number, on: boolean): void };
      };
      w.plantedOn = true;
      w.plantedLoop = function plantedLoop() {
        if (w.plantedOn) requestAnimationFrame(w.plantedLoop);
      };
      requestAnimationFrame(w.plantedLoop);
      w._frameCallbackRegistry.registerFrameCallback(() => {}, 987_654);
      w._frameCallbackRegistry.manageStateFrameCallback(987_654, true);
    });
    const running = await planted();
    expect(plantedLoops(running), "the planted requestAnimationFrame loop").toBeGreaterThan(10);
    expect(running.frameCallbacks, "the planted Reanimated frame callback").toBe(atRest.frameCallbacks + 1);

    await page.evaluate(() => {
      const w = window as unknown as { plantedOn: boolean; _frameCallbackRegistry: { unregisterFrameCallback(id: number): void } };
      w.plantedOn = false;
      w._frameCallbackRegistry.unregisterFrameCallback(987_654);
    });
    await planted();
    const released = await planted();
    expect(plantedLoops(released), "the released loop").toBe(0);
    expect(released.frameCallbacks, "the released frame callback").toBe(atRest.frameCallbacks);

    const recorder = (on: boolean) =>
      page.evaluate((start) => {
        const trace = (window as unknown as { murlanTrace: { start(): void; stop(): void } }).murlanTrace;
        if (start) trace.start();
        else trace.stop();
      }, on);
    await recorder(true);
    const tracing = await planted();
    await recorder(false);
    await planted();
    const untraced = await planted();
    expect(
      Object.entries(tracing.loops)
        .filter(([caller, n]) => !(caller in untraced.loops) && n > tracing.frames / 2)
        .map(([caller]) => caller),
      "callers the counter sees only while the trace records: its tick is counted"
    ).toEqual([]);
  });

  // Lighthouse's mobile preset: 4x CPU, 150ms RTT, 1.6 Mbps down, 750 kbps up.
  test("records first load on a throttled phone", async ({ page, baseURL }) => {
    test.setTimeout(3 * 60_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1_600 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
    await page.addInitScript(() => {
      const seen = { lcp: 0, blocking: 0 };
      (window as unknown as { __load: typeof seen }).__load = seen;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) seen.lcp = entry.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) seen.blocking += Math.max(0, entry.duration - 50);
      }).observe({ type: "longtask", buffered: true });
    });

    await openApp(page, baseURL!);
    await page.waitForTimeout(3_000);
    const load = await page.evaluate(() => {
      const seen = (window as unknown as { __load: { lcp: number; blocking: number } }).__load;
      const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0;
      return { fcp: +fcp.toFixed(0), lcp: +seen.lcp.toFixed(0), tbt: +seen.blocking.toFixed(0) };
    });
    perfLine("throttled-load", load);

    expect(load.lcp, "no largest-contentful-paint was observed").toBeGreaterThan(0);
  });
});

/** After the viewer's turn begins, the lamp has glided and its sway alone moves the light: 5 s is past the glide's own length. */
const REST_AFTER_MS = 5_000;
const REST_WINDOW_MS = 10_000;

/** The ambient groups, each as the selector whose animation the bisect switches off. */
const AMBIENT_GROUPS = {
  motes: '[data-testid="air-mote"]',
  moth: '[data-testid="air"] > div > div:not([data-testid])',
  gloss: '[data-testid="card-gloss"] *',
  endB: '*:has(> [data-testid="felt-end-b"])',
} as const;

/** The `performance` measures an e2e build records around each ambient rebuild (`e2eMeasure`), as durations by name. */
function measuresNow(page: Page): Promise<Record<string, number[]>> {
  return page.evaluate(() =>
    Object.fromEntries(
      [...new Set(performance.getEntriesByType("measure").map((e) => e.name))].map((name) => [name, performance.getEntriesByName(name, "measure").map((e) => +e.duration.toFixed(1))])
    )
  );
}

async function openRestingTable(page: Page, baseURL: string): Promise<void> {
  await page.setViewportSize(PHONE_VIEWPORT);
  await resumeSaved(page, baseURL, TURN_SAVE);
  await waitForViewerTurn(page);
  await skiaFelt(page);
  // fixed wait on purpose: the lamp's glide has to end before the table is at rest
  await page.waitForTimeout(REST_AFTER_MS);
}

test.describe("rest attribution", () => {
  test.setTimeout(5 * 60_000);

  for (const rate of [1, PHONE_CPU_RATE]) {
    test(`rest-dpr3-${rate}x: what a resting table costs`, async ({ page, baseURL }) => {
      await openRestingTable(page, baseURL!);
      await throttleCpu(page, rate);
      const rest = await restCost(page, REST_WINDOW_MS);
      perfLine(`rest-dpr3-${rate}x`, rest);
      expect(rest.beginFramesPerS, "the trace saw no frames, so nothing was measured").toBeGreaterThan(1);
      expect(rest.running, "no ambient animation was running at rest").toBeGreaterThan(10);
    });
  }

  test("the ambient animations are all on the compositor", async ({ page, baseURL }) => {
    const seen = await compositeFailures(page, () => openRestingTable(page, baseURL!));
    perfLine("composite", seen);
    expect(Object.values(seen.started).reduce((a, b) => a + b, 0), "the trace saw no animation start").toBeGreaterThan(10);
  });

  test.describe("with reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("rest-dpr3-1x-reduced: the control", async ({ page, baseURL }) => {
      await openRestingTable(page, baseURL!);
      perfLine("rest-dpr3-1x-reduced", await restCost(page, REST_WINDOW_MS));
    });
  });

  test("bisect: switching an ambient group off one at a time", async ({ page, baseURL }) => {
    await openRestingTable(page, baseURL!);
    perfLine("bisect-none", await restCost(page, REST_WINDOW_MS));
    const off = async (selector: string) => {
      const tag = await page.addStyleTag({ content: `${selector} { animation: none !important; }` });
      return async () => {
        await tag.evaluate((el) => (el as Element).remove());
      };
    };
    for (const [group, selector] of Object.entries(AMBIENT_GROUPS)) {
      const found = await page.locator(selector).count();
      const restore = await off(selector);
      perfLine(`bisect-${group}-off`, { found, ...(await restCost(page, REST_WINDOW_MS)) });
      await restore();
    }
    const restore = await off(Object.values(AMBIENT_GROUPS).join(", "));
    perfLine("bisect-all-off", await restCost(page, REST_WINDOW_MS));
    await restore();
  });

  test("animation-frame owners at rest", async ({ page, baseURL }) => {
    await page.addInitScript(RAF_OWNERS);
    await openRestingTable(page, baseURL!);
    const before = await page.evaluate(() => ({ ...(window as unknown as { __rafOwners: Record<string, number> }).__rafOwners }));
    // fixed wait on purpose: counting requests over elapsed time
    await page.waitForTimeout(3_000);
    const after = await page.evaluate(() => (window as unknown as { __rafOwners: Record<string, number> }).__rafOwners);
    const owners = Object.entries(after)
      .map(([caller, n]) => [caller, n - (before[caller] ?? 0)] as const)
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1]);
    const awake = await page.evaluate(() => {
      const registry = (window as unknown as { _frameCallbackRegistry: { activeFrameCallbacks: Set<number>; frameCallbackRegistry: Map<number, { callback: object }> } })._frameCallbackRegistry;
      return [...registry.activeFrameCallbacks].map((id) => `${id}: ${String(registry.frameCallbackRegistry.get(id)?.callback).replace(/\s+/g, " ").slice(0, 400)}`);
    });
    const renderer = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "no webgl";
    });
    perfLine("raf-owners", { renderer, felt: await page.locator('[data-testid="felt-end-b"]').count(), over3s: owners.slice(0, 12), awakeFrameCallbacks: awake });
  });

  test("rebuild cost at phone speed", async ({ page, baseURL }) => {
    test.skip(process.env.PERF_URL !== undefined, "the measures exist in an e2e build only");
    await page.addInitScript(() => {
      const w = window as unknown as { __long: number[] };
      w.__long = [];
      new PerformanceObserver((list) => w.__long.push(...list.getEntries().map((e) => e.duration))).observe({ type: "longtask", buffered: true });
    });
    await throttleCpu(page, PHONE_CPU_RATE);
    for (let run = 0; run < 3; run++) {
      await openRestingTable(page, baseURL!);
      const long = await page.evaluate(() => (window as unknown as { __long: number[] }).__long.map((d) => +d.toFixed(0)));
      perfLine(`rebuild-4x-${run}`, { longTasks: long.length, longTaskMs: long.reduce((a, b) => a + b, 0), measures: await measuresNow(page) });
    }
  });
});

/** GPU-process CPU seconds so far: on a real GPU the felt's draw cost, on SwiftShader its fill. */
async function gpuSeconds(page: Page): Promise<number> {
  const cdp = await page.context().browser()!.newBrowserCDPSession();
  const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
  await cdp.detach();
  return processInfo.filter((p) => p.type === "GPU").reduce((n, p) => n + p.cpuTime, 0);
}

test.describe("felt frame attribution", () => {
  test.use({ deviceScaleFactor: 3 });
  test.beforeEach(async ({ page }) => {
    if (!SKIA) return;
    await countRenders(page);
    await skiaOnSoftware(page);
  });
  const STATES = [
    { name: "as-is", shadows: true, glow: true },
    { name: "no-shadows", shadows: false, glow: true },
    { name: "no-glow", shadows: true, glow: false },
    { name: "neither", shadows: false, glow: false },
  ];

  for (const state of STATES) {
    for (const run of [1, 2, 3]) {
      test(`turn-dpr3 ${state.name} run ${run}: GPU milliseconds a felt frame`, async ({ page, baseURL }) => {
        test.skip(!SKIA, "the felt's frame counter exists under PERF_SKIA only");
        test.setTimeout(3 * 60_000);
        await page.setViewportSize(PHONE_VIEWPORT);
        await resumeSaved(page, baseURL!, TURN_SAVE);
        await waitForViewerTurn(page);
        await skiaFelt(page);
        await page.evaluate(
          ([shadows, glow]) => {
            const e2e = globalThis as unknown as { murlanCardShadows(on: boolean): void; murlanCardGlow(on: boolean): void };
            e2e.murlanCardShadows(shadows!);
            e2e.murlanCardGlow(glow!);
          },
          [state.shadows, state.glow]
        );
        await playCards(page, TURN_LEAD);
        const from = await gpuSeconds(page);
        const turn = await record(page, 2_500);
        const gpuMs = (await gpuSeconds(page)) - from;
        const felt = (turn.feltFps ?? 0) * 2.5;
        perfLine(`felt-${state.name}`, { feltFrames: felt, gpuMsPerFeltFrame: +(felt > 0 ? (gpuMs * 1000) / felt : 0).toFixed(2), gpuMs: +(gpuMs * 1000).toFixed(0), feltFps: turn.feltFps });
        expect(felt, "the felt never drew through the turn").toBeGreaterThan(0);
      });
    }
  }
});
