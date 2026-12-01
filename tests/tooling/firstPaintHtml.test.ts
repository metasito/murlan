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
  for (const colour of [Colors.bg, Colors.bgCard, Colors.feltDark]) {
    assert.ok(style.toLowerCase().includes(colour.toLowerCase()), `${colour} missing`);
  }
});

test("the logo is the repo's logo, byte for byte", () => {
  const src = placeholder.match(/<img[^>]*src="\/([^"]+)"/)?.[1];
  assert.ok(src, "no <img>");
  assert.deepEqual(readFileSync(path.join(root, "public", src)), readFileSync(path.join(root, "assets", "images", "logo.png")));
});

test("nothing animates", () => {
  assert.doesNotMatch(style, /animation|transition|@keyframes/);
});

test("React's first render removes it, with no script", () => {
  assert.match(style, /#root:not\(:empty\)\s*~\s*#first-paint\s*\{\s*display:\s*none/);
  assert.ok(html.indexOf('id="root"') < html.indexOf('id="first-paint"'));
});
