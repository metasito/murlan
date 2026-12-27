import type { Page } from "@playwright/test";
import { PICTURE_DEBT } from "../../../tools/ci/pictureDebt.mjs";

interface Drawn {
  file: string;
  /** Its own pixels across, and the screen's pixels it is drawn over. */
  has: number;
  over: number;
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
      drawn.push({ file: decodeURI(new URL(url, location.href).pathname).replace(/^.*?(?=assets\/images\/)/, "").replace(/\.[0-9a-f]{16,}(?=\.\w+$)/, ""), has: picture.naturalWidth, over: Math.round(picture.naturalWidth * times) });
    }
    return drawn;
  });

/** A largest copy that is named debt may be drawn as wide as the debt says it is, and no wider. A smaller copy is not excused: the larger was not taken. */
const allowed = ({ file, has }: Drawn): number => {
  const debt = /\/(large|sharp)\/|\/cloth_/.test(file) ? PICTURE_DEBT.find((entry) => entry.file === file) : undefined;
  return 1.01 * (debt?.wanted[0] ?? has);
};

/** Every picture on screen drawn over more of the screen's pixels than it has. */
export async function coarsePictures(page: Page): Promise<string[]> {
  const drawn = await drawnPictures(page);
  if (drawn.length === 0) return ["no picture is on screen"];
  return [...new Set(drawn.filter((picture) => picture.over > allowed(picture)).map(({ file, has, over }) => `${file} is ${has} wide and drawn over ${over}`))];
}
