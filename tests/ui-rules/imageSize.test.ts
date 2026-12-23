// tests/ui-rules/imageSize.test.ts — React Native lays a static image out at its asset's own size unless its style names
// one, and that size beats `absoluteFill`'s insets: the art then overruns the box it was to fill. `ART_FILL` names it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { trackedFiles } from "../helpers/trackedFiles.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FROM_RN = /import\s*\{[^}]*\bImage\b[^}]*\}\s*from\s*["']react-native["']/;

test("no React Native image is left to `absoluteFill` for its size", () => {
  const images = trackedFiles(ROOT, "app", "components").filter((file) => file.endsWith(".tsx")).flatMap((file) => {
    const source = readFileSync(path.join(ROOT, file), "utf8");
    return FROM_RN.test(source) ? [...source.matchAll(/<Image\b[\s\S]*?\/>/g)].map(([tag]) => ({ file, tag })) : [];
  });
  for (const file of ["components/CardView.tsx", "components/table/seatBack.tsx"]) assert.ok(images.some((i) => i.file === file), `${file} draws no image: this scan is looking at nothing`);
  assert.deepEqual(images.filter(({ tag }) => /absoluteFill/.test(tag)), []);
});
