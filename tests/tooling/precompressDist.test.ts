import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CONTENT_HASHED } from "../../server/http/staticPaths.ts";

const SCRIPT = path.resolve(import.meta.dirname, "..", "..", "scripts", "build", "precompressDist.mjs");

function build(font: string, page: string) {
  const dist = mkdtempSync(path.join(tmpdir(), "murlan-dist-"));
  mkdirSync(path.join(dist, "fonts"));
  writeFileSync(path.join(dist, "fonts", "Face_Text.woff2"), font);
  writeFileSync(path.join(dist, "index.html"), page);
  writeFileSync(path.join(dist, `entry-${"a".repeat(32)}.js`), "js");
  const run = spawnSync(process.execPath, [SCRIPT, dist], { encoding: "utf8" });
  const result = { run, page: readFileSync(path.join(dist, "index.html"), "utf8"), fonts: readdirSync(path.join(dist, "fonts")) };
  rmSync(dist, { recursive: true, force: true });
  return result;
}

const PAGE = 'src: url("/fonts/Face_Text.woff2") format("woff2")';
const named = (page: string) => /\/fonts\/([^"]+)"/.exec(page)![1]!;

test("the page names each font by its content, so a changed font is a new address, and the legal pages' fixed name stays", () => {
  const one = build("one", PAGE);
  assert.equal(one.run.status, 0, one.run.stderr);
  assert.match(named(one.page), CONTENT_HASHED);
  assert.deepEqual(one.fonts.sort(), [named(one.page), "Face_Text.woff2"].sort());
  assert.equal(named(build("one", PAGE).page), named(one.page));
  assert.notEqual(named(build("two", PAGE).page), named(one.page));
});

test("a page that names no font stops the build", () => {
  assert.match(build("one", "<p></p>").run.stderr, /names no font/);
});
