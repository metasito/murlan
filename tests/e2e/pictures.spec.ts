// Every picture is drawn from at least the pixels it covers, on the screens the game is played on. Only a browser knows: the
// size a picture is drawn at comes of the layout, the page's zoom and the turn of what it lies on.
import { test, expect } from "./fixtures";
import { openApp, registerNewAccount, uniqueUsername } from "./helpers/navigation";
import { offlineSave, resumeSaved } from "./helpers/offlineSeed";
import { coarsePictures } from "./helpers/pixels";
import { settled } from "./helpers/settle";
import { SETTLE_CEILING_MS } from "./helpers/menuPlaces";
import { it } from "../../locales/it.ts";

const SCREENS = [
  { on: "a PC", viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  { on: "a phone", viewport: { width: 874, height: 402 }, deviceScaleFactor: 3 },
  { on: "a large tablet", viewport: { width: 1376, height: 1032 }, deviceScaleFactor: 2 },
];

for (const { on, ...screen } of SCREENS) {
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
