// tests/e2e/ambientCadence.spec.ts — a table at rest asks the compositor for a frame only when something visible changes
// (rule 51, ADR-0020): every ambient animation runs on the compositor, and the tracks hold their value between the steps the eye can see.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openSeededGame } from "./helpers/offlineSeed";
import { compositeFailures, traced } from "./helpers/restTrace";
import { TABLE } from "./helpers/selectors";
import { skiaOnSoftware, untilSkiaFelt } from "./helpers/tableTrace";

const VIEWPORT = { width: 874, height: 402 };
const RESTED = () => (window as unknown as { murlanTrace: { frames: { lamp?: { rested: boolean } }[] } }).murlanTrace.frames.at(-1)?.lamp?.rested === true;
/** The moth's anchors, present while a flight plays: nothing else in the air is an unnamed child of a child. */
const MOTH = '[data-testid="air"] > div > div:not([data-testid])';
/** The floor on frames drawn of frames begun, at 60 Hz with the recorder's own frame callback stopped (it would draw them all): without holds every one draws (1.00). Held at the 0.25 pt band, end B changes about 44 times a second and the motes 30, so about nine in ten draw (0.89 measured). 0.95 sits between the two and is only a backstop with that margin; the guard that catches one track losing its hold is the per-track test, which reads end B, every gloss track and every mote. */
const DRAWN_OF_BEGUN = 0.95;
/** A whole swing of the lamp (6.3 to 9 s, 7.3 at the middle): end B changes on every frame as the lamp passes the centre and hardly at all at the turn, so a shorter window reads the phase it lands on. */
const SWING_MS = 7_500;
const STEPS_ANY = /^steps\(\d+/;

test.use({ reducedMotion: "no-preference", deviceScaleFactor: 1, viewport: VIEWPORT });

async function restedTable(page: Page, baseURL: string): Promise<void> {
  await skiaOnSoftware(page);
  await openSeededGame(page, baseURL, 4);
  await page.locator(TABLE).waitFor();
  await untilSkiaFelt(page);
  await page.waitForFunction(RESTED, undefined, { timeout: 60_000 });
  await expect(page.locator('[data-testid="felt-end-b"]')).toHaveCount(1);
}

/** The `linear()` tables of the held tracks on the elements `selector` finds, or on the parent of each when `parent`: how many keyframes play one, how many steps it holds, and how many of its stops slope. */
function tables(page: Page, selector: string, parent = false) {
  return page.evaluate(
    ([selector, parent]) =>
      [...document.querySelectorAll(selector as string)].flatMap((found) => {
        const a = (parent ? found.parentElement! : found).getAnimations()[0];
        if (!a) return [];
        const kf = (a.effect as KeyframeEffect).getKeyframes();
        const stops = (/^linear\((.+)\)$/.exec(String(kf[0]!.easing))?.[1] ?? "").split(", ").map((s) => s.split(" ").map(parseFloat));
        // Two stops that differ in value at different times are a slope between them: the compositor would draw every frame of it.
        const points = stops.flatMap(([v, ...at]) => at.map((p) => ({ v: v!, p })));
        const slopes = points.slice(1).filter((s, i) => s.v !== points[i]!.v && s.p !== points[i]!.p).length;
        return [{ keyframes: kf.length, steps: new Set(points.map((s) => s.p)).size - 1, slopes, unplaced: stops.filter((s) => s.length < 2).length }];
      }),
    [selector, parent] as const
  );
}

/** The easing of every keyframe but the last of the first animation on each element matching `selector`. */
function easings(page: Page, selector: string) {
  return page.locator(selector).evaluateAll((els) =>
    els.flatMap((el) => {
      const a = el.getAnimations()[0];
      return a ? [{ easings: (a.effect as KeyframeEffect).getKeyframes().slice(0, -1).map((k) => String(k.easing)) }] : [];
    })
  );
}

test("every ambient animation runs on the compositor", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const seen = await compositeFailures(page, () => restedTable(page, baseURL!));
  const total = Object.values(seen.started).reduce((a, b) => a + b, 0);
  expect(total, `animations the trace saw start: ${JSON.stringify(seen.started)}`).toBeGreaterThanOrEqual(10);
  expect(seen.started["div[air-mote]"] ?? 0, "motes started").toBeGreaterThan(0);
  expect(seen.failed, `animations Chrome kept off the compositor: ${JSON.stringify(seen.failed)}`).toEqual([]);
});

test("end B, the gloss and the motes hold their value between steps", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await restedTable(page, baseURL!);

  const endB = await tables(page, '[data-testid="felt-end-b"]', true);
  expect(endB, "end B's track").toHaveLength(1);
  const glosses = await tables(page, '[data-testid="card-gloss"] *');
  expect(glosses.length, "gloss tracks").toBeGreaterThanOrEqual(3);
  for (const track of [...endB, ...glosses]) {
    expect(track.steps, "steps a track holds").toBeGreaterThan(100);
    expect({ ...track, steps: 0 }, "a track of two keyframes whose table never slopes").toEqual({ keyframes: 2, steps: 0, slopes: 0, unplaced: 0 });
  }

  const motes = await easings(page, '[data-testid="air-mote"]');
  expect(motes.length, "motes with an animation").toBeGreaterThan(10);
  for (const m of motes) expect(m.easings.filter((e) => !STEPS_ANY.test(e)), "mote keyframes that interpolate").toEqual([]);
});

test("the moth's anchors are what the frames test hides", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await restedTable(page, baseURL!);
  await page.waitForFunction(
    () => (window as unknown as { murlanTrace: { frames: { onsets: string[] }[] } }).murlanTrace.frames.some((f) => f.onsets.includes("moment:moth")),
    undefined,
    { timeout: 30_000 }
  );
  await expect(page.locator(MOTH), "the moth's two anchors").toHaveCount(2);
});

test("a rested table draws a frame only when something visible changed", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await restedTable(page, baseURL!);
  await page.evaluate(() => (window as unknown as { murlanTrace: { stop(): void } }).murlanTrace.stop());
  await page.addStyleTag({ content: `${MOTH} { animation: none !important; opacity: 0 !important; }` });
  const { events, cdp } = await traced(page, async () => {
    // fixed wait on purpose: counting frames over elapsed time
    await page.waitForTimeout(SWING_MS);
  });
  await cdp.detach();
  const count = (name: string) => events.filter((e) => e.name === name).length;
  const [drawn, begun] = [count("DrawFrame"), count("BeginFrame")];
  expect(begun, "the trace saw no frames begin").toBeGreaterThan(60);
  expect(drawn, `drawn ${drawn} of ${begun} begun`).toBeLessThanOrEqual(DRAWN_OF_BEGUN * begun);
});
