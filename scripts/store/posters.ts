/**
 * The campaign's posters, from the repository's own art: `npm run store:posters -- [bomb|crown|rival]`.
 * No app, no Mac: designs.ts is the design, docs/app-store/posters/captions.json the words.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { POSTERS } from "./designs.ts";
import { framed, type Words } from "./frame.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIR = path.join(ROOT, "docs/app-store/posters");
const captions = JSON.parse(readFileSync(path.join(DIR, "captions.json"), "utf8")) as Record<string, Record<string, Words>>;

const [only] = process.argv.slice(2);
if (only && !POSTERS[only]) throw new Error(`no such poster: ${only} (${Object.keys(POSTERS).join(", ")})`);
const browser = await chromium.launch();
try {
  for (const [id, shapes] of Object.entries(POSTERS)) {
    if (only && only !== id) continue;
    for (const [shape, design] of Object.entries(shapes)) {
      for (const [lang, words] of Object.entries(captions[id])) {
        await framed(browser, ROOT, design, words, design.stage, path.join(DIR, `${id}-${shape}-${lang}.jpg`));
      }
    }
  }
} finally {
  await browser.close();
}
console.log(`the posters are in ${path.relative(ROOT, DIR)}`);
