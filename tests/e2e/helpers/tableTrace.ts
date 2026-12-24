import type { Page } from "@playwright/test";
import type { TraceFrame } from "../../../lib/e2eTrace";

type Recorder = { start(): void; frames: TraceFrame[] };

/** A screenshot `style` that leaves the motes and the moth out of a sample of the felt. */
export const UNLIT_AIR = '[data-testid="particles"], [data-testid="air"] { visibility: hidden !important; }';

/** This browser draws WebGL on SwiftShader, where the table keeps its fallback felt: a spec of Skia's pixels asks for them. */
export async function skiaOnSoftware(page: Page): Promise<void> {
  await page.addInitScript(() => void ((window as unknown as { murlanSkiaOnSoftware: boolean }).murlanSkiaOnSoftware = true));
}

export const startTrace = (page: Page) => page.evaluate(() => (window as unknown as { murlanTrace: Recorder }).murlanTrace.start());

/** Starts the table's trace and waits until it has drawn the Skia felt, so a pixel read is of that felt. */
export async function untilSkiaFelt(page: Page, timeout = 60_000): Promise<void> {
  await startTrace(page);
  await page.waitForFunction(
    () => (window as unknown as { murlanTrace: Recorder }).murlanTrace.frames.at(-1)?.felt === "skia",
    undefined,
    { timeout }
  );
}

/**
 * In the page: the table's cloth is painted, whether the felt's own canvas draws it or pictures do.
 * Needs the trace running. The software fallback felt is not the table a player sees, so it never counts.
 */
const CLOTH_PAINTED = () => {
  const frame = (window as unknown as { murlanTrace?: Recorder }).murlanTrace?.frames.at(-1);
  const cloth = document.querySelector('[data-testid="table-felt"]');
  if (!frame || !cloth || frame.felt === "fallback") return false;
  if (frame.felt === "skia") return true;
  const pictures = [...cloth.querySelectorAll("img")];
  return pictures.length > 0 && pictures.every((p) => p.complete && p.naturalWidth > 0);
};

/** Whether a canvas draws the cloth, rather than pictures. */
export const feltIsCanvas = (page: Page) => page.evaluate(() => (window as unknown as { murlanTrace: Recorder }).murlanTrace.frames.at(-1)?.felt === "skia");

export const clothPainted = (page: Page) => page.evaluate(CLOTH_PAINTED);

/** A PNG as RGBA, decoded by the page's own canvas. */
export async function rgbaOf(page: Page, png: Buffer): Promise<{ width: number; height: number; data: Buffer }> {
  const raw = await page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [img.width, img.height];
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const bytes = ctx.getImageData(0, 0, img.width, img.height).data;
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { width: img.width, height: img.height, b64: btoa(bin) };
  }, png.toString("base64"));
  return { width: raw.width, height: raw.height, data: Buffer.from(raw.b64, "base64") };
}
