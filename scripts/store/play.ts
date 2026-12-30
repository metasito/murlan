/**
 * Every Google Play picture, from the web build: `npm run store:play -- [--from <folder>]`.
 *
 * Any machine with Docker, or with DATABASE_URL and REDIS_URL: two of the screens are signed in, on the real server
 * and a throwaway schema. It writes docs/app-store/play/. `--from` draws again from the bare screens of an earlier run.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { FEATURE, onPlay, PICTURES, SCREEN } from "./designs.ts";
import { framed, type Words } from "./frame.ts";
import { PLAY, PLAY_LANGS } from "./kit.ts";
import { APP_PORT, databaseEnv, openTable } from "./table.ts";
import { buildWeb, screenOf } from "./web.ts";
import { redrawn } from "./webp.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "docs/app-store/play");
const LOCALES = { "en-US": "en-US", "it-IT": "it-IT", sq: "sq-AL" } as const;
const DEVICES = {
  phone: { viewport: { w: SCREEN.w / 2, h: SCREEN.h / 2 }, dpr: 3 },
  tablet: { viewport: { w: 1280, h: 800 }, dpr: 2 },
} as const;
type Device = keyof typeof DEVICES;

const { values: flags } = parseArgs({ options: { from: { type: "string" } } });
const work = flags.from ?? mkdtempSync(path.join(tmpdir(), "murlan-play-"));
const captions = JSON.parse(readFileSync(path.join(ROOT, "docs/app-store/screenshots/captions.json"), "utf8")) as Record<string, Record<string, Words>>;
const every = Object.entries(PLAY_LANGS).flatMap(([lang, { captions: said }]) =>
  (Object.keys(DEVICES) as Device[]).flatMap((device) => Object.keys(captions).map((id) => ({ lang: lang as keyof typeof PLAY_LANGS, device, id, words: captions[id][said], screen: path.join(work, `${lang}-${device}-${id}.png`) })))
);
/** Over a wide screen the words stand in two lines, the last one gold. */
const inTwo = (words: Words): Words => {
  const lines = words.title.split("\n");
  return { ...words, title: `${lines.slice(0, -1).join(" ")}\n${lines.at(-1)}` };
};

const browser = await chromium.launch();
try {
  if (!flags.from) {
    buildWeb(ROOT);
    databaseEnv(ROOT);
    // The server serves the bundle beside its API, so the page is signed in to its own origin.
    process.env.MURLAN_WEB_DIST = "dist-e2e";
    const table = await openTable();
    try {
      for (const { lang, device, id, screen } of every) {
        writeFileSync(screen, await screenOf(browser, { url: `http://127.0.0.1:${APP_PORT}`, name: id, locale: LOCALES[lang], ...DEVICES[device], table }));
        console.log(path.basename(screen));
      }
    } finally {
      await table.close();
    }
  }
  for (const { lang, device, id, words, screen } of every) {
    if (!existsSync(screen)) throw new Error(`no bare screen at ${screen}`);
    const { viewport } = DEVICES[device];
    mkdirSync(path.join(OUT, lang, device), { recursive: true });
    await framed(browser, ROOT, onPlay(PICTURES[id], device, viewport.w / viewport.h), device === "phone" ? inTwo(words) : words, PLAY.screenshot, path.join(OUT, lang, device, `${id}.jpg`), screen);
  }
  for (const [lang, { captions: said }] of Object.entries(PLAY_LANGS)) {
    await framed(browser, ROOT, FEATURE, captions["2-bots"][said], PLAY.feature, path.join(OUT, lang, "feature-graphic.jpg"));
  }
  const tab = await browser.newPage();
  writeFileSync(path.join(OUT, "icon.png"), await redrawn(tab, readFileSync(path.join(ROOT, "assets/images/icon.png")), "png", PLAY.icon.w, "png"));
} finally {
  await browser.close();
}
console.log(`the pictures are in ${path.relative(ROOT, OUT)}; the bare screens in ${work}`);
