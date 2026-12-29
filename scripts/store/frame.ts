// A store picture: the app's own screen under one line of title, at the exact size App Store Connect takes.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Browser } from "@playwright/test";
import { Colors } from "../../lib/tokens.ts";

export interface Size {
  w: number;
  h: number;
}

const MARGIN = 0.035;
const TITLE_BAND = 0.155;
const TITLE_SIZE = 0.076;
const CORNER = 0.05;
const JPEG_QUALITY = 90;

const dataUrl = (file: string, type: string) => `data:${type};base64,${readFileSync(file).toString("base64")}`;

export async function framed(browser: Browser, root: string, screen: string, title: string, size: Size, out: string): Promise<void> {
  const page = await browser.newPage({ viewport: { width: size.w, height: size.h } });
  try {
    const px = (share: number) => Math.round(share * size.h);
    const tall = size.h - px(TITLE_BAND) - px(MARGIN);
    await page.setContent(`<!doctype html><style>
      @font-face { font-family: T; src: url(${dataUrl(path.join(root, "assets/fonts/SpecialGothic_Title.ttf"), "font/ttf")}); }
      * { margin: 0; box-sizing: border-box; }
      body { width: ${size.w}px; height: ${size.h}px; overflow: hidden; color: ${Colors.white};
        background: radial-gradient(120% 130% at 50% 0%, #2440c8 0%, #141c5c 46%, ${Colors.bg} 100%); }
      h1 { height: ${px(TITLE_BAND)}px; text-align: center; white-space: nowrap; font: ${px(TITLE_SIZE)}px/${px(TITLE_BAND)}px T; }
      img { display: block; margin: 0 auto; height: ${tall}px; width: ${Math.round((tall * size.w) / size.h)}px;
        border-radius: ${px(CORNER)}px; box-shadow: 0 ${px(0.012)}px ${px(0.045)}px rgba(0,0,0,.55), 0 0 0 ${px(0.004)}px rgba(255,255,255,.16); }
    </style><h1><span>${title}</span></h1><img src="${dataUrl(screen, "image/png")}">`);
    const { titleW, font } = await page.evaluate(async () => {
      await document.fonts.ready;
      await document.querySelector("img")!.decode();
      return { titleW: document.querySelector("span")!.getBoundingClientRect().width, font: document.fonts.check("20px T") };
    });
    if (!font) throw new Error("the title's font did not load");
    if (titleW > size.w * (1 - 2 * MARGIN)) throw new Error(`"${title}" is ${Math.round(titleW)}px wide and does not fit ${size.w}px`);
    await page.screenshot({ path: out, type: "jpeg", quality: JPEG_QUALITY });
  } finally {
    await page.close();
  }
}
