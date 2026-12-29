/**
 * The app's own screens the public site shows in a phone, from the web build: `npm run store:screens`.
 * Any machine, no server. It writes docs/app-store/site/<language>/<screen>.webp, by the ids of shots.ts.
 */
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "@playwright/test";
import { encodeStoredSettings } from "../../lib/settingsEnvelope.ts";
import { OFFLINE_SAVE_KEY, SETTINGS_KEY, TUTORIAL_PROGRESS_KEY, TUTORIAL_SEEN_KEY } from "../../lib/storageKeys.ts";
import { settled } from "../../tests/e2e/helpers/settle.ts";
import { serve } from "../play-check.mjs";
import { SCREEN } from "./designs.ts";
import { TABLE, TUTORIAL_STRAIGHT } from "./scenes.ts";
import { offlineSaveOf } from "./table.ts";
import { webpOf } from "./webp.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DPR = 2;
const SETTLE_CEILING_MS = 8_000;
const LANGS = { en: "en-US", it: "it-IT", sq: "sq-AL" };

/** The next card of the fan covers all of a card but its left edge. */
const raise = async (page: Page, cards: readonly string[]) => {
  for (const card of cards) await page.getByTestId(`hand-card-${card}`).click({ position: { x: 8, y: 20 } });
};
const SCREENS: Record<string, { stored: Record<string, string>; walk: (page: Page) => Promise<void> }> = {
  "1-table": {
    stored: { [TUTORIAL_SEEN_KEY]: "1", [OFFLINE_SAVE_KEY]: offlineSaveOf(TABLE) },
    async walk(page) {
      await page.getByTestId("home-hero").click();
      await page.getByTestId("game-table").waitFor();
      await settled(page, SETTLE_CEILING_MS);
      await raise(page, TABLE.raised);
    },
  },
  "4-formats": {
    stored: { [TUTORIAL_SEEN_KEY]: "1" },
    async walk(page) {
      await page.getByTestId("home-hero").click();
      await page.getByTestId("room-options").waitFor();
    },
  },
  "5-tutorial": {
    stored: { [TUTORIAL_PROGRESS_KEY]: "straight" },
    async walk(page) {
      await page.getByTestId("tutorial-marks").waitFor();
      await settled(page, SETTLE_CEILING_MS);
      await raise(page, TUTORIAL_STRAIGHT);
    },
  },
};

const built = spawnSync(process.execPath, [path.join(ROOT, "scripts/e2e-server.mjs"), "--export"], { cwd: ROOT, stdio: "inherit" });
if (built.status !== 0) throw new Error("the web export failed");
const server = serve(path.join(ROOT, "dist-e2e"), 0);
await once(server, "listening");
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const browser = await chromium.launch();
try {
  const tab = await browser.newPage();
  for (const [lang, locale] of Object.entries(LANGS)) {
    for (const [name, { stored, walk }] of Object.entries(SCREENS)) {
      const context = await browser.newContext({ viewport: { width: SCREEN.w / DPR, height: SCREEN.h / DPR }, deviceScaleFactor: DPR, locale, hasTouch: true, reducedMotion: "reduce" });
      const page = await context.newPage();
      // Signed out, as the server says it; left unanswered, every screen says the server is down.
      await page.route("**/api/auth/me", (route) => route.fulfill({ status: 401, json: {} }));
      const entries = { [SETTINGS_KEY]: encodeStoredSettings({ soundVolume: 0, musicVolume: 0, offlineClock: "off" }), ...stored };
      await page.addInitScript((all) => { for (const [key, value] of Object.entries(all)) localStorage.setItem(key, value); }, entries);
      await page.goto(url);
      await walk(page);
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await settled(page, SETTLE_CEILING_MS);
      const out = path.join("docs/app-store/site", lang, `${name}.webp`);
      writeFileSync(path.join(ROOT, out), await webpOf(tab, await page.screenshot(), "png", SCREEN.w));
      console.log(out);
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
