// tests/e2e/seatNameContrast.spec.ts — every seat name clears 4.5:1 over the brightest and the darkest
// pixel drawn behind its glyphs, in every capture state at every phone (#1259 plan 5 task 13, Q9). The table is
// read as it stands, whatever draws it: only the names' ink and the drifting air are hidden, and only the
// canvas felt's wooden rail is left out.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openCaptureState } from "./helpers/offlineSeed";
import { PHONES } from "./helpers/phones";
import { atRest } from "./helpers/settle";
import { clothPainted, feltIsCanvas, skiaOnSoftware, startTrace, UNLIT_AIR } from "./helpers/tableTrace";
import { installVirtualClock, jump, JUMP_MS, jumpingUnder, STEP_MS, waitOnHeldClock } from "./helpers/virtualClock";
import { CAPTURE_STATES, type CaptureState } from "../../lib/captureStates";
import { contrastRatio, type Rgb } from "../../lib/contrast";

const BODY_MIN = 4.5;
// A lit name in the halo of docs/GAME-RULES.md § Decisions, "The lit seat name's contrast", holds that row's floor (tests/tooling/litFloor.test.ts).
const LIT_FLOOR = 3.1;
const NAME = '[data-testid="seat-name"]';
const PAD = 8;

type Rgba = [number, number, number, number];
type Rect = { x: number; y: number; w: number; h: number };

const parse = (css: string): Rgba => {
  const [r, g, b, a = 1] = css.match(/[\d.]+/g)!.map(Number);
  return [r, g, b, a];
};
const over = ([r, g, b, a]: Rgba, bg: number[]): Rgb => [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
const ratio = (ink: Rgba, bg: number[]) => contrastRatio(over(ink, bg), [bg[0], bg[1], bg[2]]);

async function paint(page: Page, css: string): Promise<void> {
  await page.evaluate(([sel, css]) => {
    const tag = document.getElementById("name-paint") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "name-paint" }));
    tag.textContent = `${sel} { ${css} }`;
  }, [NAME, css] as const);
  await jump(page, STEP_MS);
}

/** Decoded in the page and kept there under `key`: only the answers come back. */
async function grab(page: Page, key: string, clip: Rect): Promise<void> {
  const png = (await page.screenshot({ clip: { x: clip.x, y: clip.y, width: clip.w, height: clip.h } })).toString("base64");
  await page.evaluate(async ([key, png]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const w = window as unknown as { shots?: Record<string, ImageData> };
    (w.shots ??= {})[key] = ctx.getImageData(0, 0, img.width, img.height);
  }, [key, png] as const);
}

/** Per name, the brightest and the darkest pixel of each shot under the glyphs (white against clear, grown a pixel). `rail`: the canvas felt's wooden rail, redder than green, is not judged. */
function behindGlyphs(page: Page, clip: Rect, boxes: Rect[], keys: string[], rail: boolean) {
  return page.evaluate(
    ([clip, boxes, keys, rail]) => {
      const shots = (window as unknown as { shots: Record<string, ImageData> }).shots;
      const { width, height } = shots.clear;
      const perPt = width / clip.w;
      const lum = (d: Uint8ClampedArray, i: number) =>
        [d[i], d[i + 1], d[i + 2]].reduce((sum, c, k) => {
          const v = c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
          return sum + [0.2126, 0.7152, 0.0722][k] * v;
        }, 0);
      return boxes.map((box) => {
        const [x0, y0] = [Math.floor((box.x - clip.x) * perPt), Math.floor((box.y - clip.y) * perPt)];
        const [x1, y1] = [Math.ceil((box.x + box.w - clip.x) * perPt), Math.ceil((box.y + box.h - clip.y) * perPt)];
        const glyph = new Set<number>();
        for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) {
          for (let x = Math.max(0, x0); x < Math.min(width, x1); x++) {
            const i = (y * width + x) * 4;
            const bare = lum(shots.clear.data, i);
            if (lum(shots.white.data, i) - bare >= 0.5 * (1 - bare)) glyph.add(y * width + x);
          }
        }
        const wood = (p: number) => rail && shots.clear.data[p * 4] > shots.clear.data[p * 4 + 1];
        const grown = new Set<number>();
        for (const p of glyph) {
          const [x, y] = [p % width, Math.floor(p / width)];
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const [gx, gy] = [x + dx, y + dy];
              if (gx >= 0 && gy >= 0 && gx < width && gy < height && !wood(gy * width + gx)) grown.add(gy * width + gx);
            }
          }
        }
        return {
          pixels: grown.size,
          ...(["brightest", "darkest"] as const).reduce((out, end) => {
            out[end] = Object.fromEntries(
              keys.map((key) => {
                const d = shots[key].data;
                let best = end === "brightest" ? -1 : 2;
                let rgb = [0, 0, 0];
                for (const p of grown) {
                  const l = lum(d, p * 4);
                  if (end === "brightest" ? l > best : l < best) [best, rgb] = [l, [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]];
                }
                return [key, rgb];
              })
            );
            return out;
          }, {} as Record<"brightest" | "darkest", Record<string, number[]>>),
        };
      });
    },
    [clip, boxes, keys, rail] as const
  );
}

type Drawn = { draws: number; width: number; height: number };

/** Notes each canvas's WebGL draws and the buffer the last one filled: a canvas laid out anew keeps its old pixels, stretched, or none until it draws again. Call before the app loads. */
async function countDraws(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const drawn = new WeakMap<object, Drawn>();
    (window as unknown as { __drawn: typeof drawn }).__drawn = drawn;
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype] as unknown as Record<string, (...args: unknown[]) => unknown>[]) {
      for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "drawRangeElements"]) {
        const draw = proto[name];
        if (!draw) continue;
        proto[name] = function (this: WebGLRenderingContext, ...args: unknown[]) {
          const { canvas } = this;
          drawn.set(canvas, { draws: (drawn.get(canvas)?.draws ?? 0) + 1, width: canvas.width, height: canvas.height });
          return draw.apply(this, args);
        };
      }
    }
  });
}

/** How many draws the cloth's canvases have had, or null while one on show has yet to draw at the size it is laid out at. Pictures are the browser's own to redraw. */
const clothDraws = (page: Page, canvas: boolean) =>
  page.evaluate((canvas) => {
    const { __drawn: drawn } = window as unknown as { __drawn: WeakMap<object, Drawn> };
    const canvases = [...document.querySelectorAll<HTMLCanvasElement>('[data-testid="table-felt"] canvas')].filter((el) => getComputedStyle(el).visibility === "visible");
    if (canvas && canvases.length === 0) return null;
    let draws = 0;
    for (const el of canvases) {
      const last = drawn.get(el);
      const fits = (px: number, pt: number) => Math.abs(px - pt * devicePixelRatio) <= 1;
      if (!last || !fits(last.width, el.clientWidth) || !fits(last.height, el.clientHeight)) return null;
      draws += last.draws;
    }
    return draws;
  }, canvas);

/** The felt bakes its cloth once the window has held still 200 ms (`SIZE_SETTLES_MS`, `components/table/feltCanvas.tsx`), then draws it: over within this many still jumps. */
const STILL_JUMPS = 3;

/** The size the cloth is laid out at, its canvases with it. */
const clothSize = (page: Page) =>
  page.evaluate(() => {
    const cloth = document.querySelector('[data-testid="table-felt"]')!;
    const sizes = [cloth, ...cloth.querySelectorAll("canvas")].map((el) => el.getBoundingClientRect()).map((r) => `${Math.round(r.width)}x${Math.round(r.height)}`);
    return [...new Set(sizes)].join(" and ");
  });

async function names(page: Page): Promise<{ box: Rect; ink: string; shadow: string; lit: boolean }[]> {
  return page.evaluate((sel) =>
    [...document.querySelectorAll<HTMLElement>(sel)].map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { box: { x: r.left, y: r.top, w: r.width, h: r.height }, ink: cs.color, shadow: cs.textShadow, lit: el.dataset.lit === "true" };
    }).filter((n) => n.box.w > 0), NAME);
}

type Judged = { phone: string; lit: boolean; haloed: boolean; pixels: number; ratios: { what: string; ratio: number }[] };

/** `state`'s names at every phone, each judged over the brightest and the darkest pixel behind it. One table, its window resized: a load costs more than the other three readings. */
async function measure(page: Page, baseURL: string, state: CaptureState): Promise<Judged[]> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: PHONES[0].width, height: PHONES[0].height });
  await skiaOnSoftware(page);
  await countDraws(page);
  await installVirtualClock(page, 1259);
  waitOnHeldClock(page);
  await jumpingUnder(page, () => openCaptureState(page, baseURL, state), { navigates: true });
  await startTrace(page);
  await page.addStyleTag({ content: UNLIT_AIR });
  const judged: Judged[] = [];
  for (const phone of PHONES) {
    await page.setViewportSize({ width: phone.width, height: phone.height });
    let draws: number | null = null;
    let still = 0;
    await expect
      .poll(
        async () => {
          await jump(page, JUMP_MS);
          const painted = (await clothPainted(page)) && (await clothSize(page)) === `${phone.width}x${phone.height}`;
          const now = painted ? await clothDraws(page, await feltIsCanvas(page)) : null;
          still = now !== null && now === draws ? still + 1 : 0;
          draws = now;
          return still >= STILL_JUMPS;
        },
        { message: `${phone.name}: the cloth drawn at the window's size, and at rest`, timeout: 60_000, intervals: [50] }
      )
      .toBe(true);
    await paint(page, "");
    await atRest(page, '[data-testid="game-root"]');
    const shown = await names(page);
    expect(shown.length, `${phone.name}: the three opponents are named`).toBe(3);
    const all = shown.map((n) => n.box);
    const x = Math.max(0, Math.min(...all.map((b) => b.x)) - PAD);
    const y = Math.max(0, Math.min(...all.map((b) => b.y)) - PAD);
    const clip = { x, y, w: Math.min(phone.width, Math.ceil(Math.max(...all.map((b) => b.x + b.w)) + PAD)) - x, h: Math.min(phone.height, Math.ceil(Math.max(...all.map((b) => b.y + b.h)) + PAD)) - y };

    await paint(page, "color: transparent !important; text-shadow: none !important;");
    await grab(page, "clear", clip);
    await paint(page, "color: #FFFFFF !important; text-shadow: none !important;");
    await grab(page, "white", clip);
    await paint(page, "color: transparent !important;");
    await grab(page, "own", clip);
    const measured = await behindGlyphs(page, clip, all, ["own"], await feltIsCanvas(page));

    shown.forEach((name, i) => {
      const { pixels, brightest, darkest } = measured[i];
      judged.push({
        phone: phone.name,
        lit: name.lit,
        haloed: name.lit && name.shadow !== "none",
        pixels,
        ratios: [brightest.own, darkest.own].map((behind) => ({
          what: `${phone.name} ${JSON.stringify(name.box)}: ${name.ink} (shadow ${name.shadow}) over rgb(${behind})`,
          ratio: ratio(parse(name.ink), behind),
        })),
      });
    });
  }
  return judged;
}

for (const state of CAPTURE_STATES) {
  test(`${state.id}: every seat name clears its floor over what is drawn behind it, at every phone`, async ({ page, baseURL }, info) => {
    test.setTimeout(300_000);
    const judged = await measure(page, baseURL!, state);
    await info.attach(`seat-name-contrast-${state.id}.json`, { body: JSON.stringify(judged, null, 1), contentType: "application/json" });
    for (const phone of PHONES) {
      const here = judged.filter((n) => n.phone === phone.name);
      const least = (of: Judged[]) => Math.min(...of.flatMap((n) => n.ratios.map((r) => r.ratio))).toFixed(2);
      console.log(`${state.id}, ${phone.name} least seat-name contrast: unlit ${least(here.filter((n) => !n.lit))}, lit ${least(here.filter((n) => n.lit))}`);
      expect(here.filter((n) => n.lit).length, `${phone.name}: the seat on move alone is lit`).toBe(state.side === "bottom" ? 0 : 1);
    }
    expect(judged.length, "every name judged").toBe(PHONES.length * 3);
    for (const name of judged) expect(name.pixels, `${name.ratios[0].what} has pixels under its glyphs`).toBeGreaterThan(0);
    const bare = judged.filter((n) => !n.haloed).flatMap((n) => n.ratios);
    for (const { what, ratio } of bare) expect.soft(ratio, what).toBeGreaterThanOrEqual(BODY_MIN);
    const lit = judged.filter((n) => n.haloed).flatMap((n) => n.ratios);
    for (const { what, ratio } of lit) expect.soft(ratio, what).toBeGreaterThanOrEqual(LIT_FLOOR);
  });
}
