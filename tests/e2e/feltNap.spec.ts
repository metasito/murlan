// tests/e2e/feltNap.spec.ts — the felt is brighter, and its light falls off faster, under the lamp than away from it.
//
// Amplitude over a bare patch, which only a browser compositing the felt and the light can measure;
// `docs/agents/device-runs.md` has why "looks darker" is not a measurement.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openCaptureState } from "./helpers/offlineSeed";
import { skiaOnSoftware, UNLIT_AIR, untilSkiaFelt } from "./helpers/tableTrace";
import { CAPTURE_STATES } from "../../lib/captureStates";

const VIEWPORT = { width: 874, height: 402 };

/** Past the deal stagger; every card is at opacity 0 until its own leg runs. */
const DEALT_MS = 2_000;

const stateById = (id: string) => {
  const found = CAPTURE_STATES.find((s) => s.id === id);
  if (!found) throw new Error(`no capture state ${id}`);
  return found;
};

/** A patch of bare felt on the table's left third, clear of the seats, the pile and the hand, as a fraction of the table. */
const PATCH = { x: 0.17, y: 0.3, size: 15 };

interface Cloth {
  /** How far the brightest pixel in the patch is from the darkest. */
  amplitude: number;
  /** …and how much light is on the patch at all. */
  mean: number;
}

/** `PATCH` out of a PNG of the table alone. */
async function sample(page: Page, png: Buffer, width: number): Promise<Cloth> {
  return page.evaluate(
    async ({ png, patch, width }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no 2d context");
      ctx.drawImage(img, 0, 0);
      const scale = img.width / width;
      const { data } = ctx.getImageData(
        Math.round(patch.x * img.width),
        Math.round(patch.y * img.height),
        Math.round(patch.size * scale),
        Math.round(patch.size * scale)
      );
      let lo = Infinity;
      let hi = -Infinity;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        if (lum < lo) lo = lum;
        if (lum > hi) hi = lum;
        sum += lum;
      }
      const n = data.length / 4;
      return { amplitude: hi - lo, mean: sum / n };
    },
    { png: png.toString("base64"), patch: PATCH, width }
  );
}

async function appCloth(page: Page, baseURL: string, id: string): Promise<Cloth> {
  await page.setViewportSize(VIEWPORT);
  await skiaOnSoftware(page);
  await openCaptureState(page, baseURL, stateById(id));
  await page.waitForTimeout(DEALT_MS);
  await untilSkiaFelt(page);
  return sample(page, await page.screenshot({ type: "png", style: UNLIT_AIR }), VIEWPORT.width);
}

test("the felt is brighter and its light steeper under the lamp than across the table from it", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  // `PATCH` sits on the left third, so the lamp is over it in `lamp-left` and across the table
  // in `lamp-right`. Same pixels, same felt, same seating — only the light moves.
  const lit = await appCloth(page, baseURL!, "lamp-left");
  const dark = await appCloth(page, baseURL!, "lamp-right");
  expect(dark.mean).toBeLessThan(lit.mean);
  expect(lit.amplitude).toBeGreaterThan(dark.amplitude);
});
