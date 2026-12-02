// tests/e2e/cardShadowViews.nightly.spec.ts — no card view keeps more shadow than its contact once Skia has
// drawn (#1988 item 8), and the felt's shadow paths are rebuilt only when a card moves.
import { test, expect } from "./fixtures";
import { CANVASKIT_ROUTE, sideContext } from "./helpers/seededTables";
import type { ShadowPath } from "../../components/table/cardShadows";
import { openCaptureState } from "./helpers/offlineSeed";
import { cardViewShadows, contactOnFelt, FELT_CONTACTS, feltContactHolds, feltHolds, viewContacts } from "./helpers/cardContact";
import { skiaOnSoftware, untilSkiaFelt } from "./helpers/tableTrace";
import { CAPTURE_STATES } from "../../lib/captureStates";
import type { TraceFrame } from "../../lib/e2eTrace";

const PILE_STATE = CAPTURE_STATES.find((s) => s.id === "pile-right")!;

test("no card view casts more than its contact", async ({ browser, baseURL }) => {
  test.setTimeout(5 * 60_000);
  const page = await (await sideContext(browser, baseURL)).newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await skiaOnSoftware(page);
  await openCaptureState(page, baseURL!, PILE_STATE);
  await untilSkiaFelt(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { murlanTrace: { frames: TraceFrame[] } }).murlanTrace.frames.at(-1)?.lamp?.level ?? 0)).toBeGreaterThan(0.99);
  const counts = () =>
    page.evaluate(() => {
      const e2e = globalThis as { murlanShadowBuilds?: number; murlanGlowBuilds?: number };
      return { shadow: e2e.murlanShadowBuilds ?? 0, glow: e2e.murlanGlowBuilds ?? 0 };
    });
  const builds = async () => (await counts()).shadow;
  const rebuiltOverASecond = async () => {
    const from = await counts();
    // fixed wait on purpose: a count staying flat at rest is a claim about elapsed time.
    await page.waitForTimeout(1000);
    const to = await counts();
    return { shadow: to.shadow - from.shadow, glow: to.glow - from.glow };
  };
  const still = { shadow: 0, glow: 0 };
  expect(await rebuiltOverASecond(), "shadow paths and glow rebuilt over a second at rest").toEqual(still);
  const resting = await builds();
  const held = page.locator('[data-testid^="hand-card-"]').filter({ visible: true }).last();
  await held.click();
  await expect.poll(builds, { message: "a card that moves rebuilds the shadow paths" }).toBeGreaterThan(resting);
  await held.click();
  await expect.poll(rebuiltOverASecond, { message: "shadow paths and glow rebuilt over a second once the cards rest again" }).toEqual(still);

  const table = await cardViewShadows(page, '[id^="card-"], [data-testid^="hand-card-"]');
  expect(table.cards.filter((c) => c.key.startsWith("pile:")).length, "cards on the pile").toBeGreaterThan(0);
  expect(table.others, `platform shadows and glows among the views of the table's ${table.cards.length} cards`).toEqual([]);
  expect(
    table.cards.map((c) => [`${c.path} ${c.key}`, c.contacts]),
    "each card's own contact, a seat fan's drawn by the felt"
  ).toEqual(table.cards.map((c) => [`${c.path} ${c.key}`, viewContacts(c)]));
  const feltDraws: ShadowPath[] = ["cast", ...FELT_CONTACTS.filter((path) => table.cards.some((c) => c.path === path))];
  const holds = await feltHolds(page, () => expect.poll(rebuiltOverASecond).toEqual(still), feltDraws);
  expect(Object.keys(holds).sort(), "the shadow paths the felt holds for the seeded table").toEqual([...feltDraws].sort());
  expect(
    table.cards.filter((c) => feltContactHolds(holds, c.key) !== contactOnFelt(c.path)).map((c) => `${c.path} ${c.key}`),
    "cards whose contact the felt draws where their view should, or does not where it should"
  ).toEqual([]);
  await page.context().close();
});

test("before Skia has drawn, a card view keeps its own shadow, and drops it once Skia has", async ({ browser, baseURL }) => {
  test.setTimeout(5 * 60_000);
  const page = await (await sideContext(browser, baseURL)).newPage();
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(CANVASKIT_ROUTE, async (route) => {
    await held;
    await route.continue();
  });
  await skiaOnSoftware(page);
  await openCaptureState(page, baseURL!, PILE_STATE);
  const shadow = () => page.locator('[data-testid="card-box"]').first().evaluate((n) => getComputedStyle(n).boxShadow);
  await expect.poll(shadow).not.toBe("none");
  release();
  await untilSkiaFelt(page);
  await expect.poll(shadow).toBe("none");
  await page.context().close();
});
