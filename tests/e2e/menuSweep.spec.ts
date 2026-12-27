// tests/e2e/menuSweep.spec.ts — home and the pages of a player, swept as menuHeight.spec.ts sweeps the rest
// (helpers/menuPlaces.ts `sweep`), and the sweep's own eye held to telling two things that do touch.
import { test, expect } from "./fixtures";
import { openApp } from "./helpers/navigation";
import { settled } from "./helpers/settle";
import { drawnOverlaps } from "./helpers/drawnOverlaps";
import { button, HOME_PLACES, OPENED_IN, PLAYER_PLACES, SETTLE_CEILING_MS, sweep } from "./helpers/menuPlaces";
import { it } from "../../locales/it.ts";

test.use({ reducedMotion: "reduce" });

sweep("home and the pages of a player", [HOME_PLACES, PLAYER_PLACES]);

test("two things that do touch are told", async ({ page, baseURL }) => {
  await page.setViewportSize(OPENED_IN);
  await openApp(page, baseURL!);
  await page.goto("/lobby?mode=bot");
  await button(page, it["lobby.start"]).waitFor();
  await settled(page, SETTLE_CEILING_MS);
  expect(await drawnOverlaps(page)).toEqual([]);
  await page.getByTestId("portrait").nth(1).evaluate((el) => (el.style.transform = "translateX(-60px)"));
  expect((await drawnOverlaps(page)).join()).toContain("picture");
  await page.getByTestId("portrait").nth(1).evaluate((el) => (el.style.transform = "translate(-144px, 60px)"));
  expect((await drawnOverlaps(page)).join(), "a portrait over the name under it").toContain('"');
});
