// tests/e2e/sharpArrives.spec.ts — a sharp picture that comes after the table opened is drawn there and then, and none is drawn over more pixels than it has.
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { coarsePictures } from "./helpers/pixels";
import { settled } from "./helpers/settle";
import { it } from "../../locales/it.ts";

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });

const SETTLE_CEILING_MS = 5_000;
const SHARP = /\/(table\/sharp|cards\/(mid|large))\//;
/** The table and the opponents' backs: a face has one picture for every size. */
const DRAWN = ["table-picture", "seat-back"].map((id) => `[data-testid="${id}"]`);
/** What must not move: the table's picture is another piece of the same table, so its rim stands for it. */
const STANDS = ["table-cloth", "seat-back", "card-box"].map((id) => `[data-testid="${id}"]`);

/** The files each of those is drawn from. A seat's back has its picture under its light, in one element's backgrounds. */
const drawnFrom = (page: Page) =>
  page.evaluate(
    (drawn) =>
      drawn.map((of) =>
        [...new Set([...document.querySelectorAll<HTMLElement>(of)].map((el) => el.querySelector<HTMLImageElement>("img")?.src ?? /url\("([^"]+)"\)/.exec(getComputedStyle(el).backgroundImage)?.[1] ?? "nothing"))].join(" ")
      ),
    DRAWN
  );

type Watched = { murlanStood: { places: Set<string>; frames: number } };

/** Every place those stand in from here on, frame by frame. */
const watch = (page: Page) =>
  page.evaluate((stands) => {
    const stood = { places: new Set<string>(), frames: 0 };
    (window as unknown as Watched).murlanStood = stood;
    const look = () => {
      stood.frames++;
      stood.places.add([...document.querySelectorAll(stands)].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }).join("|"));
      requestAnimationFrame(look);
    };
    look();
  }, STANDS.join());

test("sharp pictures that come late take the soft ones' place on the open table", async ({ page, baseURL }) => {
  let letCome = () => {};
  const late = new Promise<void>((come) => (letCome = come));
  await page.route(SHARP, async (route) => {
    await late;
    await route.continue();
  });
  await resumeSaved(page, baseURL!, offlineSave({ seats: 4, turn: 0 }), { holdTurn: true });
  await expect(page.locator(DRAWN[1]).first()).toBeVisible();
  await settled(page, SETTLE_CEILING_MS);
  for (const [i, from] of (await drawnFrom(page)).entries()) {
    expect(from, `${DRAWN[i]} has a picture`).toContain("/assets/images/");
    expect(from, `${DRAWN[i]} before the sharp one came`).not.toMatch(SHARP);
  }

  await watch(page);
  letCome();
  for (const [i, of] of DRAWN.entries())
    await expect.poll(async () => (await drawnFrom(page))[i].split(" ").filter((src) => !SHARP.test(src)), { message: `${of} still drawn soft`, timeout: 15_000 }).toEqual([]);
  await settled(page, SETTLE_CEILING_MS);
  const { places, frames } = await page.evaluate(() => {
    const { murlanStood } = window as unknown as Watched;
    return { places: murlanStood.places.size, frames: murlanStood.frames };
  });
  expect(frames).toBeGreaterThan(1);
  expect(places, "places the table and its cards stood in").toBe(1);
});

test("only a picture with nothing finer in it may be drawn over more pixels than it has", async ({ page }) => {
  const drawn = (paint: string) => page.evaluate((paint) => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [200, 200];
    const pen = canvas.getContext("2d")!;
    if (paint === "soft") {
      const light = pen.createRadialGradient(100, 100, 0, 100, 100, 140);
      for (let i = 0; i <= 20; i++) light.addColorStop(i / 20, `rgba(0,0,0,${0.25 - 0.25 * Math.cos((Math.PI * i) / 20)})`);
      pen.fillStyle = light;
      pen.fillRect(0, 0, 200, 200);
    } else pen.fillRect(60, 60, 80, 80);
    document.body.innerHTML = `<div style="width:600px;height:600px;background:url(${canvas.toDataURL()}) 0 0 / 100% 100%"></div>`;
  }, paint);
  await drawn("soft");
  expect(await coarsePictures(page)).toEqual([]);
  await drawn("sharp");
  expect(await coarsePictures(page)).toHaveLength(1);
});

/** Only a browser knows how large a picture is drawn: it comes of the layout, the page's zoom and the turn of what it lies on. */
const DEVICES = [
  { on: "a PC", viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  { on: "a phone", viewport: { width: 874, height: 402 }, deviceScaleFactor: 3 },
  { on: "a large tablet", viewport: { width: 1376, height: 1032 }, deviceScaleFactor: 2 },
];

for (const { on, ...screen } of DEVICES) {
  test(`no picture is drawn over more pixels than it has on ${on}`, async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({ ...screen, baseURL, locale: "it-IT", reducedMotion: "reduce" });
    const page = await context.newPage();
    // A sharp one may still be on its way.
    const sharp = (where: string) => expect.poll(() => coarsePictures(page), { message: where, timeout: 20_000 }).toEqual([]);
    await openApp(page, baseURL!);
    await registerNewAccount(page, uniqueUsername("px"));
    await openApp(page, baseURL!);
    await sharp("home");
    for (const path of ["/lobby?mode=bot", "/quickmatch", "/rules", "/friends", "/tutorial"]) {
      await page.goto(path);
      await settled(page, SETTLE_CEILING_MS);
      await sharp(path);
    }
    await page.goto("/profile");
    await page.getByTestId("own-card").click();
    await settled(page, SETTLE_CEILING_MS);
    await sharp("the portrait's back");
    await page.getByRole("tab", { name: it["home.customize"] }).click();
    await page.getByTestId("look-sample").first().waitFor();
    await sharp("personalise");
    await resumeSaved(page, baseURL!, offlineSave({ seats: 4, turn: 0, holding: [["K_hearts", "4_spades"], ["3_clubs"], ["5_hearts"], ["6_spades"]], pile: { cards: ["9_clubs"], by: 2 } }));
    await sharp("the table");
    await context.close();
  });
}
