import type { Page } from "@playwright/test";
import PICTURE_DEBT from "../../../tools/ci/pictureDebt.json";

interface Drawn {
  file: string;
  /** Its own pixels across, and the screen's pixels it is drawn over. */
  has: number;
  over: number;
  /** The most any of its pixels changes, of 255, when it is drawn at half its size and back: near nothing in one that has no detail its own pixels were needed for. Measured of one drawn over more than it has. */
  lost?: number;
}

/** Every picture on screen, each turned one by its own size and not by its box's. */
const drawnPictures = (page: Page): Promise<Drawn[]> =>
  page.evaluate(async () => {
    const drawnAt = (el: HTMLElement): number => {
      let k = el.currentCSSZoom;
      for (let at: Element | null = el; at; at = at.parentElement) {
        const { transform } = getComputedStyle(at);
        if (transform === "none") continue;
        const { m11, m12, m21, m22 } = new DOMMatrix(transform);
        k *= Math.sqrt(Math.abs(m11 * m22 - m12 * m21));
      }
      return k * devicePixelRatio;
    };
    const at = (from: CanvasImageSource, w: number, h: number) => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [w, h];
      const pen = canvas.getContext("2d", { willReadFrequently: true })!;
      pen.imageSmoothingQuality = "high";
      pen.drawImage(from, 0, 0, w, h);
      return { canvas, data: pen.getImageData(0, 0, w, h).data };
    };
    const lostAtHalf = (picture: HTMLImageElement): number => {
      const [w, h] = [picture.naturalWidth, picture.naturalHeight];
      const own = at(picture, w, h).data;
      const back = at(at(picture, Math.ceil(w / 2), Math.ceil(h / 2)).canvas, w, h).data;
      let most = 0;
      for (let i = 0; i < own.length; i += 4) {
        most = Math.max(most, Math.abs(own[i + 3] - back[i + 3]));
        for (let c = i; c < i + 3; c++) most = Math.max(most, Math.abs(own[c] * own[i + 3] - back[c] * back[i + 3]) / 255);
      }
      return most;
    };
    const lost = new Map<string, number>();
    const drawn = [];
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const { backgroundImage, backgroundSize } = getComputedStyle(el);
      const url = /url\("([^"]+)"\)/.exec(backgroundImage)?.[1];
      const box = el.getBoundingClientRect();
      if (!url || box.width < 1 || box.right <= 0 || box.bottom <= 0 || box.left >= innerWidth || box.top >= innerHeight) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      const k = drawnAt(el);
      const [w, h] = [(el.offsetWidth * k) / picture.naturalWidth, (el.offsetHeight * k) / picture.naturalHeight];
      const times = backgroundSize === "contain" ? Math.min(w, h) : Math.max(w, h);
      const [has, over] = [picture.naturalWidth, Math.round(picture.naturalWidth * times)];
      if (over > has && !lost.has(url)) lost.set(url, lostAtHalf(picture));
      drawn.push({ file: decodeURI(new URL(url, location.href).pathname).replace(/^.*?(?=assets\/images\/)/, "").replace(/\.[0-9a-f]{16,}(?=\.\w+$)/, ""), has, over, lost: lost.get(url) });
    }
    return drawn;
  });

/** A largest copy that is named debt may be drawn as wide as the debt says it is, and no wider. A smaller copy is not excused: the larger was not taken. */
const allowed = ({ file, has }: Drawn): number => {
  const debt = /\/(large|sharp)\/|\/cloth_/.test(file) ? PICTURE_DEBT.find((entry) => entry.file === file) : undefined;
  return 1.01 * (debt?.wanted[0] ?? has);
};

/** Steps of 255 a soft light or shade may lose at half its size, which no eye tells and rounding alone comes near. */
const SOFT = 2;

/** Every picture on screen drawn over more of the screen's pixels than it has, unless it is so soft that more would show nothing more. */
export async function coarsePictures(page: Page): Promise<string[]> {
  const drawn = await drawnPictures(page);
  if (drawn.length === 0) return ["no picture is on screen"];
  return [...new Set(drawn.filter((picture) => picture.over > allowed(picture) && !((picture.lost ?? Infinity) <= SOFT)).map(({ file, has, over }) => `${file} is ${has} wide and drawn over ${over}`))];
}
