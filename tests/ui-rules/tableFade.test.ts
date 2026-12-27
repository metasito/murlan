// A table picture that fades in on Android's default 300ms is a card or cloth
// arriving late over a table already playing. Every image on the table path
// says fadeDuration={0}; a scan is the only check that can see a prop no run
// of the web suite renders (the fade is Android's).
import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { blankComments, componentSources, jsxTags } from "../helpers/sourceScan.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// The table path: the table's own pictures, the card, and the seat figure and
// shared picture the table draws through.
const ON_TABLE = (rel: string) =>
  rel.startsWith("components/table/") ||
  rel === "components/CardView.tsx" ||
  rel === "components/parts/Figure.tsx" ||
  rel === "components/parts/Picture.tsx";

test("every image on the table path sets fadeDuration={0}", () => {
  const sites: { file: string; line: number; tag: string }[] = [];
  for (const [rel, src] of componentSources(repoRoot)) {
    if (!ON_TABLE(rel)) continue;
    const clean = blankComments(src);
    for (const tag of jsxTags(clean)) {
      if (tag.isClose || (tag.name !== "Image" && tag.name !== "Animated.Image")) continue;
      sites.push({ file: rel, line: clean.slice(0, tag.start).split("\n").length, tag: tag.text });
    }
  }
  // Floored (rule 49): a renamed tree or a scan gone blind finds nothing and
  // must fail, not pass by not looking. The table draws well over a dozen.
  assert.ok(sites.length >= 12, `only ${sites.length} table-path images found; the scan is blind or the path moved`);
  for (const file of ["components/table/tablePicture.tsx", "components/table/seatBack.tsx", "components/CardView.tsx"]) {
    assert.ok(sites.some((s) => s.file === file), `no image found in ${file}; the scan is blind or the file moved`);
  }
  const fading = sites.filter((s) => !/fadeDuration=\{\s*0\s*\}/.test(s.tag));
  assert.deepEqual(
    fading.map((s) => `${s.file}:${s.line}`),
    [],
    "table-path images without fadeDuration={0} fade in over the playing table"
  );
});
