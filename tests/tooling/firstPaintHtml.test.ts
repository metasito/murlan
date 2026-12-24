// tests/tooling/firstPaintHtml.test.ts — public/index.html paints the opening's first moment before
// any script runs, from the app's own colour and picture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Menu } from "../../lib/tokens.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const html = readFileSync(path.join(root, "public", "index.html"), "utf8");
const placeholder = html.match(/<div id="first-paint"[\s\S]*?<\/div>/)?.[0] ?? "";
/** The first thing a slow phone draws. */
const WORD_BUDGET = 55_000;
const style = html.match(/<style id="first-paint-style">([\s\S]*?)<\/style>/)?.[1] ?? "";

test("the page carries a placeholder with its own inline style", () => {
  assert.notEqual(placeholder, "");
  assert.notEqual(style, "");
});

test("the ground is the dark the opening starts in", () => {
  assert.match(style, new RegExp(`background:\\s*${Menu.night};`, "i"));
});

test("the placeholder and the opening draw one still word", () => {
  const src = placeholder.match(/<img[^>]*src="\/([^"]+)"/)?.[1];
  assert.ok(src, "no <img>");
  assert.equal(readFileSync(path.join(root, "components", "Opening.tsx"), "utf8").match(/uri: "\/([^"]+)"/)?.[1], src);
  const file = readFileSync(path.join(root, "public", src));
  assert.equal(file.toString("latin1", 0, 4) + file.toString("latin1", 8, 12), "RIFFWEBP");
  assert.ok(file.length <= WORD_BUDGET, `${src} is ${file.length} bytes`);
});

test("the web app and the native app draw one logo file, asked for early on the web", () => {
  const wordmark = readFileSync(path.join(root, "components", "Wordmark.tsx"), "utf8");
  const logo = wordmark.match(/uri: "\/([^"]+)"/)?.[1];
  assert.ok(logo);
  assert.equal(wordmark.match(/require\("\.\.\/public\/([^"]+)"\)/)?.[1], logo);
  assert.ok(html.includes(`<link rel="preload" as="image" href="/${logo}" fetchpriority="low" />`));
  assert.equal(readFileSync(path.join(root, "public", logo)).toString("latin1", 12, 16), "VP8L", "the logo is lossless");
});

test("nothing animates", () => {
  assert.doesNotMatch(style, /animation|transition|@keyframes/);
});

test("React's first screen removes it, with no script", () => {
  assert.match(style, /#root:not\(:empty\)\s*~\s*#first-paint\s*\{\s*display:\s*none/);
  assert.match(style, /@supports selector\(:has\(\*\)\)\s*\{\s*#root:not\(:empty\):not\(:has\(> \* > \*\)\)\s*~\s*#first-paint\s*\{\s*display:\s*block/);
  assert.ok(html.indexOf('id="root"') < html.indexOf('id="first-paint"'));
});
