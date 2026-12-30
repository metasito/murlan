/**
 * The app's own screens the public site shows in a phone, from the web build: `npm run store:screens`.
 * Any machine, no server. It writes docs/app-store/site/<language>/<screen>.webp, by the ids of shots.ts.
 */
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { serve } from "../play-check.mjs";
import { SCREEN } from "./designs.ts";
import { buildWeb, screenOf } from "./web.ts";
import { webpOf } from "./webp.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DPR = 2;
const LANGS = { en: "en-US", it: "it-IT", sq: "sq-AL" };

buildWeb(ROOT);
const server = serve(path.join(ROOT, "dist-e2e"), 0);
await once(server, "listening");
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const browser = await chromium.launch();
try {
  const tab = await browser.newPage();
  for (const [lang, locale] of Object.entries(LANGS)) {
    for (const name of ["1-table", "4-formats", "5-tutorial"]) {
      const screen = await screenOf(browser, { url, name, locale, viewport: { w: SCREEN.w / DPR, h: SCREEN.h / DPR }, dpr: DPR });
      const out = path.join("docs/app-store/site", lang, `${name}.webp`);
      writeFileSync(path.join(ROOT, out), await webpOf(tab, screen, "png", SCREEN.w));
      console.log(out);
    }
  }
} finally {
  await browser.close();
  server.close();
}
