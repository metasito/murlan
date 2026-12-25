// tests/e2e/sharpArrives.spec.ts — a sharp picture that comes after the table opened is drawn there and then.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { settled } from "./helpers/settle";

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });

const SETTLE_CEILING_MS = 5_000;
const SHARP = /\/(table\/sharp|cards\/large)\//;
/** The table, the opponents' backs and the viewer's cards. */
const DRAWN = ["table-picture", "seat-back", "card-box"].map((id) => `[data-testid="${id}"]`);
/** What must not move: the table's picture is another piece of the same table, so its rim stands for it. */
const STANDS = ["table-cloth", "seat-back", "card-box"].map((id) => `[data-testid="${id}"]`);

/** The files each of those is drawn from. A seat's back has its picture under its light, in one element's backgrounds. */
const drawnFrom = (page: Page) =>
  page.evaluate(
    (drawn) =>
      drawn.map((of) =>
        [...new Set([...document.querySelectorAll<HTMLElement>(of)].map((el) => el.querySelector<HTMLImageElement>("img")?.src ?? /url\("([^"]+)"\)/.exec(getComputedStyle(el).backgroundImage)?.[1] ?? "nothing"))].join(" ")
      ),
    DRAWN
  );

type Watched = { murlanStood: { places: Set<string>; frames: number } };

/** Every place those stand in from here on, frame by frame. */
const watch = (page: Page) =>
  page.evaluate((stands) => {
    const stood = { places: new Set<string>(), frames: 0 };
    (window as unknown as Watched).murlanStood = stood;
    const look = () => {
      stood.frames++;
      stood.places.add([...document.querySelectorAll(stands)].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }).join("|"));
      requestAnimationFrame(look);
    };
    look();
  }, STANDS.join());

test("sharp pictures that come late take the soft ones' place on the open table", async ({ page, baseURL }) => {
  let letCome = () => {};
  const late = new Promise<void>((come) => (letCome = come));
  await page.route(SHARP, async (route) => {
    await late;
    await route.continue();
  });
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, turn: 0 }), { holdTurn: true });
  await expect(page.locator(DRAWN[1]).first()).toBeVisible();
  await settled(page, SETTLE_CEILING_MS);
  for (const [i, from] of (await drawnFrom(page)).entries()) {
    expect(from, `${DRAWN[i]} has a picture`).toContain("/assets/images/");
    expect(from, `${DRAWN[i]} before the sharp one came`).not.toMatch(SHARP);
  }

  await watch(page);
  letCome();
  for (const [i, of] of DRAWN.entries())
    await expect.poll(async () => (await drawnFrom(page))[i].split(" ").filter((src) => !SHARP.test(src)), { message: `${of} still drawn soft`, timeout: 15_000 }).toEqual([]);
  await settled(page, SETTLE_CEILING_MS);
  const { places, frames } = await page.evaluate(() => {
    const { murlanStood } = window as unknown as Watched;
    return { places: murlanStood.places.size, frames: murlanStood.frames };
  });
  expect(frames).toBeGreaterThan(1);
  expect(places, "places the table and its cards stood in").toBe(1);
});
