// tests/tooling/firstPaintHtml.test.ts — public/index.html paints the felt and the logo before
// any script runs, from the app's own colours and the logo already in the repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Colors } from "../../lib/tokens.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const html = readFileSync(path.join(root, "public", "index.html"), "utf8");
const placeholder = html.match(/<div id="first-paint"[\s\S]*?<\/div>/)?.[0] ?? "";
const style = html.match(/<style id="first-paint-style">([\s\S]*?)<\/style>/)?.[1] ?? "";

test("the page carries a placeholder with its own inline style", () => {
  assert.notEqual(placeholder, "");
  assert.notEqual(style, "");
});

test("the felt is the home screen's own backdrop colours", () => {
  for (const colour of [Colors.bg, Colors.bgCard, Colors.backdropFoot]) {
    assert.ok(style.toLowerCase().includes(colour.toLowerCase()), `${colour} missing`);
  }
});

test("the placeholder, the web app and the native app draw one logo file", () => {
  const src = placeholder.match(/<img[^>]*src="\/([^"]+)"/)?.[1];
  assert.ok(src, "no <img>");
  const wordmark = readFileSync(path.join(root, "components", "Wordmark.tsx"), "utf8");
  assert.equal(wordmark.match(/uri: "\/([^"]+)"/)?.[1], src);
  assert.equal(wordmark.match(/require\("\.\.\/public\/([^"]+)"\)/)?.[1], src);
  const file = readFileSync(path.join(root, "public", src));
  assert.equal(file.toString("latin1", 0, 4) + file.toString("latin1", 8, 12), "RIFFWEBP");
  assert.equal(file.toString("latin1", 12, 16), "VP8L", "the logo is lossless");
});

test("nothing animates", () => {
  assert.doesNotMatch(style, /animation|transition|@keyframes/);
});

test("React's first screen removes it, with no script", () => {
  assert.match(style, /#root:not\(:empty\)\s*~\s*#first-paint\s*\{\s*display:\s*none/);
  assert.match(style, /@supports selector\(:has\(\*\)\)\s*\{\s*#root:not\(:empty\):not\(:has\(> \* > \*\)\)\s*~\s*#first-paint\s*\{\s*display:\s*block/);
  assert.ok(html.indexOf('id="root"') < html.indexOf('id="first-paint"'));
});
