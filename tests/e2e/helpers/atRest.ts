import { expect, type Page } from "@playwright/test";

/** Waits out an entrance rise: the element's box is the same on two reads a frame apart, and it is opaque. */
export async function atRest(page: Page, selector: string) {
  let last = "";
  await expect
    .poll(
      async () => {
        const now = await page.evaluate((sel) => {
          const el = document.querySelector(sel);
          if (!el) return "";
          let o = 1;
          for (let n: Element | null = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
          const r = el.getBoundingClientRect();
          return o === 1 ? `${r.top},${r.left},${r.height}` : "";
        }, selector);
        const still = now !== "" && now === last;
        last = now;
        return still;
      },
      { message: `${selector} at rest`, intervals: [100], timeout: 15_000 }
    )
    .toBe(true);
}
