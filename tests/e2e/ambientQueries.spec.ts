// tests/e2e/ambientQueries.spec.ts — a table at rest asks the page for its running animations only when one starts (rule 51):
// `getAnimations()` flushes style, and the gloss and felt end B drift checks used to ask it four times a second each.
import { test, expect } from "./fixtures";
import { openSeededGame } from "./helpers/offlineSeed";
import { TABLE } from "./helpers/selectors";
import { skiaOnSoftware, untilSkiaFelt } from "./helpers/tableTrace";

const VIEWPORT = { width: 874, height: 402 };
const WINDOW_MS = 5000;
/** The lamp's glide to the viewer has ended, and its sway alone moves the light. */
const RESTED = () => (window as unknown as { murlanTrace: { frames: { lamp?: { rested: boolean } }[] } }).murlanTrace.frames.at(-1)?.lamp?.rested === true;

test.use({ reducedMotion: "no-preference", deviceScaleFactor: 1, viewport: VIEWPORT });

test("a resting table asks the page for its animations only when one starts", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const w = window as unknown as { __animationQueries: number };
    w.__animationQueries = 0;
    const ask = Element.prototype.getAnimations;
    Element.prototype.getAnimations = function (this: Element, options?: GetAnimationsOptions) {
      w.__animationQueries++;
      return ask.call(this, options);
    };
  });
  await skiaOnSoftware(page);
  await openSeededGame(page, baseURL!, 4);
  await page.locator(TABLE).waitFor();
  await untilSkiaFelt(page);
  await page.waitForFunction(RESTED, undefined, { timeout: 60_000 });
  await expect(page.locator('[data-testid="felt-end-b"]')).toHaveCount(1);

  const glosses = await page.locator('[data-testid="card-gloss"]').count();
  expect(glosses, "the table shows the cards' gloss").toBeGreaterThan(0);

  const asked = () => page.evaluate(() => (window as unknown as { __animationQueries: number }).__animationQueries);
  const before = await asked();
  // fixed wait on purpose: counting queries over elapsed time
  await page.waitForTimeout(WINDOW_MS);
  const delta = (await asked()) - before;
  test.info().annotations.push({ type: "queries", description: `${delta} getAnimations calls over ${WINDOW_MS} ms, ${glosses} glosses` });
  expect(delta).toBeLessThan(4 * glosses);
});
