// The page on a stepped clock (#1255). The measurements behind each step are #1250's findings, § "What I measured".
import type { Page } from "@playwright/test";
import { mulberry32 } from "../../support/game.ts";

export const STEP_MS = 16;

declare global {
  interface Window {
    murlanStepAnimations(ms: number): void;
    murlanStep(ms: number): Promise<void>;
    murlanJump(ms: number): Promise<void>;
    murlanTask(): Promise<void>;
    murlanRealFrame(): Promise<void>;
  }
}

/**
 * Tasks yielded after each frame. The paused clock never lets React's scheduler yield mid-work, but a render, the passive
 * effects of its commit and an update those effects schedule are each a task of their own, all behind the frame.
 */
const TASKS_AFTER_FRAME = 3;

/** Animations before timers: one a timer or rAF creates during the step then reads 0, as a browser reads 0 to 15 ms, not the whole step. */
async function orderedStep(ms: number, animations: (ms: number) => unknown, timers: (ms: number) => Promise<void>): Promise<void> {
  await animations(ms);
  await timers(ms);
}

export const EPOCH = new Date("2026-09-24T12:00:00Z");
const INSTALL_LEAD_MS = 60 * 60_000;

/**
 * Must run before the first navigation: a clock installed after load lets time flow first, and
 * two runs then differ (the mockup's lamp sway moved up to 11 px). `page.clock` drives rAF and
 * timers but not CSS animations; CDP holds those still from the first frame, or a transition the
 * page starts on load runs in real time until it is held, and the first frame differs run to run.
 */
export async function installVirtualClock(page: Page, seed: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
  const install = (generator: typeof mulberry32, seed: number, ordered: typeof orderedStep, tasksAfter: number) => {
    Math.random = generator(seed);
    // Each animation is paused the first time it is seen and only then seeked: every seek of a running
    // one makes the DevTools Animation domain send its whole keyframe list (75 ms a step at 51 tracks of
    // 621 keyframes, against 8 paused). A paused animation never finishes on its own, so the seek that
    // reaches its end finishes it, and `animationend` and Reanimated's completions still fire. One the
    // app paused itself is not in the set and stays where it is. In the page so a spec's own stepping
    // loop calls this one rather than keeping a copy.
    const held = new WeakSet<Animation>();
    window.murlanStepAnimations = (ms) => {
      for (const a of document.getAnimations()) {
        if (!held.has(a) && a.playState === "running") {
          a.pause();
          held.add(a);
        }
        if (!held.has(a) || a.playState !== "paused" || a.currentTime === null) continue;
        const to = Number(a.currentTime) + ms;
        if (to >= Number(a.effect?.getComputedTiming().endTime ?? Infinity)) a.finish();
        else a.currentTime = to;
      }
    };
    interface Controller {
      runFor(ms: number): Promise<void>;
      fastForward(ms: number): Promise<void>;
      _embedder: { setTimeout(task: () => void, ms?: number): () => void; postTask(task: () => void): void };
    }
    const controller = () => {
      const clock = (globalThis as unknown as { __pwClock?: { controller: Controller } }).__pwClock?.controller;
      if (!clock) throw new Error("Playwright's in-page clock is not installed");
      return clock;
    };
    // Playwright 1.66 yields a message after every timer it fires, and React's render, a message too, then runs between two
    // timers due at once; a browser runs both first and renders once. A real `setTimeout`, its yield until then, keeps that.
    const embedder = controller()._embedder;
    if (typeof embedder?.postTask !== "function" || typeof embedder.setTimeout !== "function") throw new Error("Playwright's in-page clock no longer yields through _embedder.postTask");
    embedder.postTask = (task) => void embedder.setTimeout(task);
    window.murlanTask = () =>
      new Promise((resolve) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => resolve();
        ch.port2.postMessage(null);
      });
    window.murlanRealFrame = () =>
      new Promise((resolve) => {
        const real = (globalThis as unknown as { __pwClock?: { builtins?: { requestAnimationFrame?: typeof requestAnimationFrame } } }).__pwClock?.builtins?.requestAnimationFrame;
        if (!real) throw new Error("Playwright's in-page clock no longer keeps the browser's own requestAnimationFrame");
        real(() => resolve());
      });
    window.murlanStep = (ms) => ordered(ms, window.murlanStepAnimations, (ms) => controller().runFor(ms));
    // A browser clamps that `setTimeout` to 4 ms: a round of 2,600 timers waited 11 s in them. A browser runs one
    // frame's callbacks back to back, so this does, then yields.
    window.murlanJump = async (ms) => {
      const real = embedder.setTimeout;
      embedder.setTimeout = (task, delay) => (delay === undefined ? (task(), () => {}) : real(task, delay));
      try {
        await ordered(ms, window.murlanStepAnimations, (ms) => controller().fastForward(ms));
      } finally {
        embedder.setTimeout = real;
      }
      for (let k = 0; k < tasksAfter; k++) await window.murlanTask();
    };
    // `page.clock` fakes performance.now() but not this stamp's performanceTime, which stays on the
    // real clock; the engine maps a moment's `at` through it, so every sound would read seconds late.
    AudioContext.prototype.getOutputTimestamp = function () {
      return { contextTime: this.currentTime, performanceTime: performance.now() };
    };
  };
  // The blank page's clock runs in real time until the pause, and `pauseAt` throws once it has passed the time it is given.
  await page.clock.install({ time: EPOCH.getTime() - INSTALL_LEAD_MS });
  // After the clock's own script, which runs first in each document: this one reaches into its controller.
  await page.addInitScript({ content: `(${String(install)})(${String(mulberry32)}, ${seed}, ${String(orderedStep)}, ${TASKS_AFTER_FRAME});` });
  await page.clock.pauseAt(EPOCH);
}

/**
 * After navigation, the clock onto rAF's grid: rAF fires at `16 - ticks % 16`, and the real
 * time that leaks in between `install` and `pauseAt` leaves ticks off it by a varying amount,
 * which reaches every animation that reads `performance.now()` when it starts.
 */
export async function takeOver(page: Page): Promise<void> {
  await page.clock.runFor(1);
  const ticks = await page.evaluate(() => performance.now());
  const offGrid = (STEP_MS - (ticks % STEP_MS)) % STEP_MS;
  if (offGrid > 0) await page.clock.runFor(offGrid);
}

/** Through `page.clock`, whose replay log carries the step into a document opened after it; `murlanStep` bypasses that log. */
export async function step(page: Page, ms: number = STEP_MS): Promise<void> {
  await orderedStep(ms, (ms) => page.evaluate((ms) => window.murlanStepAnimations(ms), ms), (ms) => page.clock.runFor(ms));
}

/** Every animation's name and `currentTime` now, in the order the document lists them. */
export async function animationPhase(page: Page): Promise<{ name: string; currentTime: number | null }[]> {
  return page.evaluate(() =>
    document.getAnimations().map((a) => ({
      name: a instanceof CSSAnimation ? a.animationName : a.id,
      currentTime: a.currentTime === null ? null : Number(a.currentTime),
    }))
  );
}

/**
 * `step`, then `read` evaluated in the page, in one round trip rather than three: each one waits
 * behind the frame the last step dirtied. It drives Playwright's in-page clock directly, which
 * leaves the step out of the log Playwright replays into a new document, so nothing may navigate
 * after it. `ms` null reads without stepping.
 */
export async function stepThen<T>(page: Page, ms: number | null, read: string): Promise<T> {
  return page.evaluate(`(async () => {
    const ms = ${ms};
    if (ms !== null) await globalThis.murlanStep(ms);
    return ${read};
  })()`) as Promise<T>;
}

/**
 * `n` frames in one round trip, each its own `murlanStep` followed by `TASKS_AFTER_FRAME` tasks, as a round trip per
 * frame gives React; `read` is evaluated after each. The same log caveat as `stepThen`.
 */
export function stepFrames<T = null>(page: Page, n: number, read = "null"): Promise<T[]> {
  if (!Number.isInteger(n) || n < 0) throw new Error(`stepFrames: ${n} is not a count of frames`);
  return page.evaluate(`(async () => {
    const out = [];
    for (let i = 0; i < ${n}; i++) {
      await globalThis.murlanStep(${STEP_MS});
      for (let k = 0; k < ${TASKS_AFTER_FRAME}; k++) await globalThis.murlanTask();
      out.push(${read});
    }
    return out;
  })()`) as Promise<T[]>;
}

/**
 * The app boots on real network events, so this advances virtual time in chunks while it polls,
 * against a real-time budget: a virtual one runs out before the bundle arrives.
 */
export async function stepUntil(
  page: Page,
  ready: () => Promise<boolean>,
  what: string,
  { chunkMs = STEP_MS * 6, realMs = 90_000 } = {}
): Promise<void> {
  const deadline = Date.now() + realMs;
  while (Date.now() < deadline) {
    if (await ready()) return;
    await step(page, chunkMs);
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`${what}: not ready after ${realMs} ms`);
}

/** The longest one jump may be: under every stage of the exchange (`Motion.exchange`), so each arms the next one's own timers. */
export const JUMP_MS = STEP_MS * 12;

/**
 * `ms` pass as on a device that drops frames: in jumps, each firing a due timer or rAF once, in one frame,
 * where `step` runs every one. It reaches a moment cheaply and measures nothing on the way.
 * The same log caveat as `stepThen`.
 */
export async function jump(page: Page, ms: number): Promise<void> {
  await page.evaluate(
    async ([ms, most]) => {
      for (let left = ms; left > 0; left -= most) await window.murlanJump(Math.min(left, most));
    },
    [ms, JUMP_MS] as const
  );
}

/**
 * Up to `most` frames, each a `murlanJump` of one frame, with `read` evaluated after each: `stepFrames` without its real 4 ms a
 * timer, so a timer due inside a frame fires at its end. Ends early once `done`, evaluated with `out`, the readings so far, holds.
 */
export function jumpFrames<T = null>(page: Page, most: number, read = "null", done = "false"): Promise<T[]> {
  if (!Number.isInteger(most) || most < 1) throw new Error(`jumpFrames: ${most} is not a count of frames`);
  return page.evaluate(`(async () => {
    const out = [];
    while (out.length < ${most}) {
      await globalThis.murlanJump(${STEP_MS});
      out.push(${read});
      if (${done}) break;
    }
    return out;
  })()`) as Promise<T[]>;
}

/**
 * Runs `action`, whose locators wait on the real clock, with the page's clock jumping on beneath it until it settles. One that
 * navigates says so: the jumps then wait for its document. Not for a press: the clock would run through it.
 */
export async function jumpingUnder<T>(page: Page, action: () => Promise<T>, { navigates = false } = {}): Promise<T> {
  let settled = false;
  const loaded = navigates ? page.waitForEvent("load") : null;
  const running = action().finally(() => (settled = true));
  // Both are awaited only while the other holds: a jump that throws, or an action that never loads, must fail as itself.
  for (const p of [loaded, running]) p?.catch(() => {});
  await Promise.race([loaded, running]);
  while (!settled) await jump(page, JUMP_MS);
  return running;
}

/** Jumps until `ready`, read after each, for `most` ms of the page's own time: a state that comes and goes is never jumped past unread, as it is `jumpingUnder` a poll. */
export async function jumpUntil(page: Page, ready: () => Promise<boolean>, what: string, most = 15_000): Promise<void> {
  for (let waited = 0; !(await ready()); waited += JUMP_MS) {
    if (waited >= most) throw new Error(`${what}: not in ${most} ms on the held clock`);
    await jump(page, JUMP_MS);
  }
}

/**
 * From here on this page's own waits pass on its held clock, so a helper written for real time (`tap`,
 * `settled`, `atRest`, a game's driver) presses and waits through it unchanged: `waitForTimeout` jumps its
 * length, `waitForFunction` jumps `polling` ms between readings and times out on virtual time, and a release is
 * followed by the frame that answers it. A locator's `waitFor` or an `expect` still polls a page that
 * stands still: `jumpUntil` or `jumpingUnder` first.
 */
export function waitOnHeldClock(page: Page): void {
  page.waitForTimeout = (ms) => jump(page, ms);
  page.waitForFunction = ((read: (arg: unknown) => unknown, arg: unknown, { timeout = 30_000, polling }: { timeout?: number; polling?: number | "raf" } = {}) => {
    const every = typeof polling === "number" ? polling : JUMP_MS;
    return page.evaluateHandle(`(async () => {
      const read = ${String(read)};
      const arg = ${JSON.stringify(arg) ?? "undefined"};
      for (let waited = 0; ; waited += ${every}) {
        const seen = await read(arg);
        if (seen) return seen;
        if (waited >= ${timeout}) throw new Error("waitForFunction: not in ${timeout} ms on the held clock");
        await globalThis.murlanJump(${every});
        // The browser sends a transition's end or a resize with a frame of its own, which jumps alone outrun.
        await globalThis.murlanRealFrame();
      }
    })()`);
  }) as Page["waitForFunction"];
  const up = page.mouse.up.bind(page.mouse);
  page.mouse.up = async (o) => {
    await up(o);
    await jump(page, STEP_MS);
  };
}

/** `paintedFrames`' in-page hook: `sample` runs at the end of every frame until it returns false. */
export type EachPaint = (sample: (t: number) => boolean | void) => void;

/**
 * Before the first navigation: gives the page `murlanEachPaint`. A sampler in a plain rAF callback
 * runs before Reanimated's own in the same frame, so it reads a React commit made between two frames
 * beside a transform the next frame's mapper has not yet written, a state the browser never paints.
 * This keeps one callback last in every frame, after all the page's. Install it after
 * `installVirtualClock`: the clock assigns `window.requestAnimationFrame` and would replace the
 * hook, so `murlanEachPaint` throws when a request no longer reaches it.
 */
export async function paintedFrames(page: Page): Promise<void> {
  const install = () => {
    const raf = window.requestAnimationFrame;
    const caf = window.cancelAnimationFrame;
    const samplers: ((t: number) => boolean | void)[] = [];
    let last = 0;
    let inFrame = false;
    const close = (t: number) => {
      last = 0;
      inFrame = false;
      for (const s of [...samplers]) if (s(t) === false) samplers.splice(samplers.indexOf(s), 1);
      // Kept armed with no sampler left: only a frame `close` ends tells a request inside a frame from one between.
      arm();
    };
    const arm = () => {
      if (last) caf.call(window, last);
      last = raf.call(window, close);
    };
    // A request made inside a frame is for the next one, which `close` arms for itself; one made
    // between frames joins the frame `last` waits on, so `last` moves behind it.
    let reached = false;
    const hooked = (cb: FrameRequestCallback) => {
      reached = true;
      const id = raf.call(window, (t: number) => {
        inFrame = true;
        cb(t);
      });
      if (last && !inFrame) arm();
      return id;
    };
    // The app wraps rAF in turn, calling what it read here, so its wrapper sits above the hook.
    let top: typeof window.requestAnimationFrame = hooked;
    Object.defineProperty(window, "requestAnimationFrame", { configurable: true, get: () => top, set: (v) => (top = v) });
    (window as unknown as { murlanEachPaint: EachPaint }).murlanEachPaint = (sample) => {
      reached = false;
      caf.call(window, window.requestAnimationFrame(() => {}));
      if (!reached) throw new Error("paintedFrames: window.requestAnimationFrame was replaced after it was installed; install it after installVirtualClock");
      samplers.push(sample);
      if (last) return;
      inFrame = false;
      arm();
    };
  };
  await page.addInitScript(install);
}
