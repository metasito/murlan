import { test, expect } from "./fixtures";
test("site", async ({ page }) => {
  test.setTimeout(170_000);
  let wide = 0;
  for (const [w, h] of [[390, 844], [1280, 800]]) for (const path of ["", "it/", "sq/", "privacy.html", "support.html"]) {
    await page.setViewportSize({ width: w, height: h });
    const r = await page.goto(`https://murlanroyale.com/${path}`, { waitUntil: "load" }).catch((e) => (console.log("LOG", path, String(e).slice(0, 150)), null));
    await page.evaluate(async () => { for (const i of document.images) { i.loading = "eager"; await i.decode().catch(() => {}); } });
    const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, broken: [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src), links: [...document.links].map((a) => a.getAttribute("href")) }));
    console.log("LOG", w, path, r?.status(), JSON.stringify(m).slice(0, 700));
    await page.screenshot({ path: `tests/e2e/test-results/site/${w}-${path.replace("/", "") || "en"}.png`, fullPage: true });
    wide++;
  }
  expect(wide, "fails on purpose, to keep the pictures").toBe(0);
});
