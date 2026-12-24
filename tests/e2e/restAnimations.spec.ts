// tests/e2e/restAnimations.spec.ts — a table at rest runs nothing (rule 51): no animation in the document, no canvas on
// the page, and no CanvasKit fetched for one, with motion on and the viewer on move.
import { test, expect } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { atRest } from "./helpers/settle";
import { SETTINGS_KEY } from "../../lib/storageKeys";

const SAMPLES = 40;

test.use({ reducedMotion: "no-preference", viewport: { width: 874, height: 402 } });

test("a table at rest runs no animation and draws on no canvas", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const wasm: string[] = [];
  page.on("request", (r) => void (r.url().endsWith(".wasm") && wasm.push(r.url())));
  // The turn clock's own drain is the one thing a waiting table moves.
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [SETTINGS_KEY, JSON.stringify({ offlineClock: "off" })]);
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
  expect(await page.locator("canvas").count(), "canvases on the page").toBe(0);
  expect(wasm, "CanvasKit fetched").toEqual([]);
});
