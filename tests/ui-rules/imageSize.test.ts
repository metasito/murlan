// tests/ui-rules/imageSize.test.ts — React Native lays a static image out at its asset's own size unless its style names
// one, and that size beats `absoluteFill`'s insets: the art then overruns the box it was to fill. `ART_FILL` names it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOTS = ["app", "components"];
const FROM_RN = /import\s*\{[^}]*\bImage\b[^}]*\}\s*from\s*["']react-native["']/;
const images = ROOTS.flatMap((root) => readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).map((f) => join(root, f).replaceAll("\\", "/"))).flatMap((file) => {
  const source = readFileSync(file, "utf8");
  return FROM_RN.test(source) ? [...source.matchAll(/<Image\b[\s\S]*?\/>/g)].map(([tag]) => ({ file, tag })) : [];
});

test("no React Native image is left to `absoluteFill` for its size", () => {
  for (const file of ["components/CardView.tsx", "components/table/seatBack.tsx"]) assert.ok(images.some((i) => i.file === file), `${file} draws no image: this scan is looking at nothing`);
  assert.deepEqual(images.filter(({ tag }) => /absoluteFill/.test(tag)), []);
});
