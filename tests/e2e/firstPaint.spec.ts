// tests/e2e/firstPaint.spec.ts — a slow phone sees the game's name before the JS bundle has
// run, where the opening then picks it up.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { openApp } from "./helpers/navigation";
import { tapPoint } from "./helpers/press";
import { E2E_OPENING_KEY } from "../../lib/storageKeys.ts";

const PHONE = { width: 844, height: 390 };

test("with scripts blocked, the built page paints the dark and the name", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: PHONE });
  const page = await context.newPage();
  await page.goto(baseURL!);
  const placeholder = page.locator("#first-paint");
  await expect(placeholder).toBeVisible();
  const logo = placeholder.locator("img");
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  const box = (await logo.boundingBox())!;
  expect(box.width).toBeGreaterThan(200);
  expect(Math.abs(box.x + box.width / 2 - PHONE.width / 2)).toBeLessThan(2);
  expect(await placeholder.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(7, 11, 36)");
  const message = page.locator("noscript");
  await expect(message).toBeVisible();
  const covered = await message.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== el;
  });
  expect(covered, "the noscript message sits under the placeholder").toBe(false);
  await context.close();
});

test("under reduced motion nothing in the placeholder animates", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, reducedMotion: "reduce", viewport: PHONE });
  const page = await context.newPage();
  await page.goto(baseURL!);
  const running = await page.locator("#first-paint, #first-paint *").evaluateAll((els) =>
    els.length === 0 ? -1 : els.filter((el) => getComputedStyle(el).animationName !== "none" || getComputedStyle(el).transitionDuration !== "0s").length
  );
  expect(running, "-1 means the placeholder is missing").toBe(0);
  await context.close();
});

test("once the app mounts the placeholder is gone", async ({ page, baseURL }) => {
  await page.setViewportSize(PHONE);
  await openApp(page, baseURL!);
  await expect(page.locator("#first-paint")).toBeAttached();
  await expect(page.locator("#first-paint")).toBeHidden();
});

/** The opening gives way to home when its pictures are late (components/Opening.tsx), so what it draws is read with them in the cache. */
async function withPicturesIn(page: Page, baseURL: string) {
  await page.goto(`${baseURL}/?warm`);
  await page.getByTestId("home-hero").waitFor();
  await page.waitForLoadState("networkidle");
}

for (const viewport of [{ width: 844, height: 390 }, { width: 1440, height: 900 }]) {
  test(`the opening picks the name up where the page drew it, without a gap, at ${viewport.width}x${viewport.height}`, async ({ page, baseURL }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript((key) => {
      window.localStorage.setItem(key, "1");
      const kept = ((window as unknown as { kept: { who: string; box: number[] }[] }).kept = []) as { who: string; box: number[] }[];
      const drawn = (el: Element | null | undefined) => {
        if (!el) return null;
        for (let up: Element | null = el; up; up = up.parentElement) if (getComputedStyle(up).display === "none" || getComputedStyle(up).opacity === "0") return null;
        const { x, y, width, height } = el.getBoundingClientRect();
        return width ? [x, y, width, height] : null;
      };
      const see = () => {
        const page = drawn(document.querySelector("#first-paint img"));
        const word = drawn(document.querySelector('[data-testid="opening-word"]'));
        const plate = drawn(document.querySelector('[data-testid="opening-plate"]'));
        const [who, box] = plate ? ["film", plate] : word ? ["app", word] : page ? ["page", page] : ["nobody", []];
        if (document.body && kept.at(-1)?.who !== who) kept.push({ who, box });
        return who;
      };
      const look = () => {
        if (see() !== "film") requestAnimationFrame(look);
      };
      // The document is `interactive` before its deferred scripts run. With the bundle in the cache the app can
      // take the page over inside the first frame, and a look taken only once a frame then never sees the page's word.
      document.addEventListener("readystatechange", see, { once: true });
      requestAnimationFrame(look);
    }, E2E_OPENING_KEY);
    await withPicturesIn(page, baseURL!);
    await openApp(page, baseURL!);
    const kept = () => page.evaluate(() => (window as unknown as { kept: { who: string; box: number[] }[] }).kept);
    await expect.poll(async () => (await kept()).at(-1)?.who).toBe("film");
    const frames = await kept();
    const from = frames.slice(frames.findIndex((f) => f.who === "page"));
    expect(from.map((f) => f.who).filter((who) => who !== "app"), "who drew the name").toEqual(["page", "film"]);
    for (const { who, box } of from) {
      const off = Math.max(...box.map((v, i) => Math.abs(v - from[0].box[i])));
      expect(off, `how far the name jumps as the ${who} takes it over`).toBeLessThan(1.5);
    }
  });
}

test("the opening leaves the logo where home draws it, a tap ends it at once, and a page read again has none", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.addInitScript((key) => window.localStorage.setItem(key, "1"), E2E_OPENING_KEY);
  const film = page.getByTestId("opening-film");
  const opening = page.getByTestId("opening");
  const logo = page.locator('[data-testid="home-brand"] [role=img]').first();

  await withPicturesIn(page, baseURL!);
  await openApp(page, baseURL!);
  await film.waitFor({ state: "attached" });
  const flown = page.locator('[data-testid="opening-film"] [role=img]').last();
  await page.waitForFunction(() => {
    const home = document.querySelector('[data-testid="home-brand"] [role=img]')?.getBoundingClientRect();
    const film = [...document.querySelectorAll('[data-testid="opening-film"] [role=img]')].at(-1)?.getBoundingClientRect();
    if (home && film) (window as unknown as { gap: number }).gap = Math.hypot(home.x - film.x, home.y - film.y, home.width - film.width);
    return !film && home;
  }, undefined, { polling: "raf" });
  await expect(flown).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { gap: number }).gap), "how far the logo jumps as home takes it over").toBeLessThan(3);
  await expect(logo).toBeVisible();

  await page.goto(`${baseURL}/?again`);
  await film.waitFor({ state: "attached" });
  await tapPoint(page, 420, 200);
  await expect(opening).toHaveCount(0, { timeout: 1_000 });
  await expect(page.getByTestId("home-hero")).toBeVisible();
  expect(new URL(page.url()).pathname, "the tap reached home").toBe("/");

  await page.reload();
  await page.getByTestId("home-hero").waitFor();
  await expect(opening).toHaveCount(0);
});

for (const [pressed, next] of [["home-rules", /\/rules/], ["home-hero", /\/lobby/], ["home-account-settings", /\/settings$/]] as const) {
  test(`a press on ${pressed} while the logo is still on its way takes the logo off what comes next`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.addInitScript((key) => window.localStorage.setItem(key, "1"), E2E_OPENING_KEY);
    await withPicturesIn(page, baseURL!);
    await openApp(page, baseURL!, { flies: true });
    const opening = page.getByTestId("opening");
    // Home may be pressed as soon as the opening lets presses through, with the logo still flying.
    await page.waitForFunction(() => {
      const over = document.querySelector('[data-testid="opening"]');
      return over && getComputedStyle(over).pointerEvents === "none";
    }, undefined, { polling: "raf" });
    await page.getByTestId(pressed).evaluate((el: HTMLElement) => {
      const from = performance.now();
      const seen = ((window as unknown as { seen: number[] }).seen = [] as number[]);
      const look = () => {
        const logo = [...document.querySelectorAll('[data-testid="opening-film"] [role=img]')].at(-1);
        let shown = logo ? 1 : 0;
        for (let up: Element | null | undefined = logo; up; up = up.parentElement) shown *= Number(getComputedStyle(up).opacity);
        seen.push(shown > 0.01 ? logo!.getBoundingClientRect().width : 0);
        if (seen.at(-1)) (window as unknown as { lasted: number }).lasted = performance.now() - from;
        if (document.querySelector('[data-testid="opening"]')) requestAnimationFrame(look);
      };
      look();
      el.click();
    });
    await expect(page).toHaveURL(next);
    await expect(opening).toHaveCount(0, { timeout: 1_500 });
    const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen);
    expect(seen[0], "the logo was not on its way when home was pressed").toBeGreaterThan(0);
    expect(Math.max(...seen.slice(1).map((width, i) => width - seen[i])), "how much the logo comes back by").toBeLessThan(20);
    // Left alone it is on its way for over a second.
    expect(await page.evaluate(() => (window as unknown as { lasted: number }).lasted), "how long the logo is still seen").toBeLessThan(700);
  });
}

test("home is still seen as the camera goes past it to a page, and nothing of it can be scrolled out of its place", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openApp(page, baseURL!, { flies: true });
  expect(await page.locator("main").evaluate((home) => { home.scrollTop = 100; return home.scrollTop; }), "home scrolls").toBe(0);
  const covered = await page.getByTestId("home-rules").evaluate(async (el: HTMLElement) => {
    el.click();
    const home = document.querySelector("main")!;
    while (document.querySelectorAll("main").length < 2) await new Promise(requestAnimationFrame);
    let ground = document.querySelectorAll("main")[1].parentElement;
    while (ground && !ground.contains(home) && getComputedStyle(ground).backgroundColor === "rgba(0, 0, 0, 0)") ground = ground.parentElement;
    return !ground!.contains(home);
  });
  expect(covered, "the page's own ground lies over home while it comes").toBe(false);
});

test("the finished logo is asked for only once the opening has its own pictures", async ({ page, baseURL }) => {
  await page.addInitScript((key) => window.localStorage.setItem(key, "1"), E2E_OPENING_KEY);
  const order: string[] = [];
  const name = (url: string) => url.split("/").at(-1)!.split(/[?.]/)[0];
  page.on("request", (request) => void (name(request.url()) === "logo" && order.push("logo asked for")));
  page.on("requestfinished", (request) => void (name(request.url()) === "opening" && order.push("the opening is in")));
  await openApp(page, baseURL!);
  await expect.poll(() => order).toContain("logo asked for");
  expect(order).toEqual(["the opening is in", "logo asked for"]);
});
