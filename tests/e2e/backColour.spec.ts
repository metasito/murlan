// tests/e2e/backColour.spec.ts — an opponent's cards are the colour of the back its player chose. The table draws
// that back's art under the light of the hand it stands in: each drawn back is measured in OKLCH, laid flat, against
// its own art alone. The light may take a little of the brightness and nothing of the colour.
import type { Page } from "@playwright/test";
import { PNG } from "pngjs";
import { test, expect } from "./fixtures";
import { openSeededGame } from "./helpers/offlineSeed";
import { CARD_BACK_IDS } from "../../lib/cosmetics.ts";
import { SETTINGS_KEY } from "../../lib/storageKeys";

test.use({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3 });

/** Points in from a back's edges, past the hairline of light along them. */
const INSET = 3;
/** The least of its art's lightness a back keeps in the hand's light, and how far its chroma may stand from its art's at that same light. */
const LIT = 0.86;
const CHROMA = 0.007;
const HUE = 4;
/** Below this chroma a colour is a grey, and its hue is noise. */
const GREY = 0.02;

interface Oklch { L: number; C: number; h: number }

function meanOklch(png: { width: number; height: number; data: Buffer }): Oklch {
  const [sum, n] = [[0, 0, 0], png.width * png.height];
  for (let i = 0; i < png.data.length; i += 4) {
    const [r, g, b] = [0, 1, 2].map((c) => {
      const v = png.data[i + c]! / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    sum[0]! += 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    sum[1]! += 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    sum[2]! += 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  }
  const [L, a, b] = sum.map((v) => v / n) as [number, number, number];
  return { L, C: Math.hypot(a, b), h: (Math.atan2(b, a) * 180) / Math.PI };
}

/** The top hand's front and last backs as drawn, and the art alone, each laid flat over the page at its own size. */
async function flatBacks(page: Page): Promise<Record<"art" | "front" | "last", Oklch>> {
  const boxes = await page.evaluate(() => {
    const backs = [...document.querySelectorAll<HTMLElement>('[data-testid="top-seat"] [data-testid="seat-back"]')].sort((a, b) => Number(a.style.zIndex) - Number(b.style.zIndex));
    const sheet = document.body.appendChild(document.createElement("div"));
    sheet.style.cssText = "position:fixed;inset:0;z-index:99999;background:#000";
    const { width, height } = getComputedStyle(backs[0]!);
    const lay = (el: HTMLElement, left: number) => {
      sheet.appendChild(el);
      Object.assign(el.style, { position: "absolute", transform: "none", left: `${left}px`, top: "20px", width, height });
      return { x: left, y: 20, width: parseFloat(width), height: parseFloat(height) };
    };
    const art = document.createElement("img");
    art.src = getComputedStyle(backs.at(-1)!).backgroundImage.match(/url\("([^"]+)"\)/)![1]!;
    const boxes = { art: lay(art, 20), front: lay(backs.at(-1)!.cloneNode(true) as HTMLElement, 80), last: lay(backs[0]!.cloneNode(true) as HTMLElement, 140) };
    return art.decode().then(() => boxes);
  });
  const measured = {} as Record<"art" | "front" | "last", Oklch>;
  for (const name of ["art", "front", "last"] as const) {
    const { x, y, width, height } = boxes[name];
    const clip = { x: x + INSET, y: y + INSET, width: width - 2 * INSET, height: height - 2 * INSET };
    measured[name] = meanOklch(PNG.sync.read(await page.screenshot({ clip })));
  }
  return measured;
}

for (const id of CARD_BACK_IDS)
  test(`an opponent's ${id} backs keep their art's colour`, async ({ page, baseURL }) => {
    await page.addInitScript(([key, cardBack]) => localStorage.setItem(key!, JSON.stringify({ cardBack })), [SETTINGS_KEY, id]);
    await openSeededGame(page, baseURL!, 4, 13, 0, true);
    await expect(page.locator(`[data-testid="top-seat"] [data-testid="seat-back"][style*="back_${id}"]`)).toHaveCount(13);
    const { art, front, last } = await flatBacks(page);
    const told = `${id}: ${JSON.stringify({ art, front, last }, (_, v) => (typeof v === "number" ? Number(v.toFixed(3)) : v))}`;
    console.log(told);
    for (const back of [front, last]) {
      const lit = back.L / art.L;
      expect(lit, `lightness, ${told}`).toBeGreaterThanOrEqual(LIT);
      expect(lit, `lightness, ${told}`).toBeLessThanOrEqual(1);
      expect(Math.abs(back.C - art.C * lit), `chroma, ${told}`).toBeLessThanOrEqual(CHROMA);
      if (art.C >= GREY) expect(Math.abs(((back.h - art.h + 540) % 360) - 180), `hue, ${told}`).toBeLessThanOrEqual(HUE);
    }
  });
