// tests/e2e/backColour.spec.ts — an opponent's cards are the colour of the back its player chose. The lamp over a held hand
// shades the back's art and never recolours it: each drawn back is measured in OKLCH, laid flat, against its own art alone.
import type { Page } from "@playwright/test";
import { PNG } from "pngjs";
import { test, expect } from "./fixtures";
import { openSeededGame } from "./helpers/offlineSeed";
import { CARD_BACK_IDS } from "../../lib/cosmetics.ts";
import { SETTINGS_KEY } from "../../lib/storageKeys";

test.use({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3 });

/** Points in from a back's edges, past the hairline of light along them. */
const INSET = 3;
/** The front back against its art. A lamp that brightened the art instead stood 0.10 to 0.20 lighter. */
const FRONT = { lighter: 0.02, darker: 0.03 };
/** The last of thirteen lies deepest in shade, and is never lighter than the front one. */
const LAST_DARKER = 0.12;
const CHROMA_UP = 0.003;
/** The front back's; a grey wash at the art's own lightness passes every other bound. */
const CHROMA_DOWN = 0.005;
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

/**
 * The top hand's front and last backs as drawn, and the art alone, each laid flat over the page at its own size. The last goes
 * without its first layer, the next back's shade: in the hand almost all of that lies under the next back.
 */
async function flatBacks(page: Page): Promise<Record<"art" | "front" | "last", Oklch>> {
  const boxes = await page.evaluate(() => {
    const backs = [...document.querySelectorAll<HTMLElement>('[data-testid="top-seat"] [data-testid="seat-back"]')].sort((a, b) => Number(a.style.zIndex) - Number(b.style.zIndex));
    const sheet = document.body.appendChild(document.createElement("div"));
    sheet.style.cssText = "position:fixed;inset:0;z-index:99999;background:#000";
    const lay = (from: HTMLElement, left: number, artOnly = false) => {
      const flat = sheet.appendChild(from.cloneNode(true) as HTMLElement);
      const { width, height } = getComputedStyle(from);
      Object.assign(flat.style, { transform: "none", left: `${left}px`, top: "20px" });
      if (artOnly) Object.assign(flat.style, { backgroundImage: getComputedStyle(from).backgroundImage.match(/url\("[^"]+"\)$/)![0], backgroundSize: "100% 100%", backgroundBlendMode: "normal" });
      return { x: left, y: 20, width: parseFloat(width), height: parseFloat(height) };
    };
    const boxes = { art: lay(backs.at(-1)!, 20, true), front: lay(backs.at(-1)!, 80), last: lay(backs[0]!, 140) };
    const last = sheet.lastElementChild as HTMLElement;
    last.style.backgroundSize = getComputedStyle(last).backgroundSize.replace(/^[^,]+/, "0px 0px");
    return boxes;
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
    expect(front.L - art.L, `front lightness, ${told}`).toBeLessThanOrEqual(FRONT.lighter);
    expect(art.L - front.L, `front lightness, ${told}`).toBeLessThanOrEqual(FRONT.darker);
    expect(last.L, `last lightness, ${told}`).toBeLessThan(front.L);
    expect(art.L - last.L, `last lightness, ${told}`).toBeLessThanOrEqual(LAST_DARKER);
    expect(art.C - front.C, `front chroma, ${told}`).toBeLessThanOrEqual(CHROMA_DOWN);
    for (const back of [front, last]) {
      expect(back.C - art.C, `chroma, ${told}`).toBeLessThanOrEqual(CHROMA_UP);
      if (art.C >= GREY) expect(Math.abs(((back.h - art.h + 540) % 360) - 180), `hue, ${told}`).toBeLessThanOrEqual(HUE);
    }
  });
