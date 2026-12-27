import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { trackedFiles } from "../helpers/trackedFiles.ts";

// ADR-0027: upstream Skia forces every iOS Metal layer transparent and ignores
// the canvas `opaque` prop, so the patch that wired the prop through was
// removed with the felt it served. A canvas asking for an opaque layer would
// now be silently transparent; that need is a new decision, caught here.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

function canvasTags(source: string): string[] {
  const tags: string[] = [];
  for (const start of source.matchAll(/<Canvas\b/g)) {
    let depth = 0;
    let i = start.index + 1;
    for (; i < source.length && !(depth === 0 && source[i] === ">" && source[i - 1] !== "="); i += 1) {
      if (source[i] === "{") depth += 1;
      if (source[i] === "}") depth -= 1;
    }
    tags.push(source.slice(start.index, i + 1));
  }
  return tags;
}

const asksOpaque = (source: string) =>
  canvasTags(source).some((tag) => /\bopaque\b(?!\s*=\s*\{\s*false\s*\})/.test(tag));

test("an opaque canvas is found in every spelling", () => {
  assert.equal(asksOpaque(`<Canvas style={s} opaque>`), true);
  assert.equal(asksOpaque(`<Canvas onSize={() => {}} opaque={on} />`), true);
  assert.equal(asksOpaque(`<Canvas\n  ref={r}\n  opaque\n/>`), true);
  assert.equal(asksOpaque(`<Canvas opaque={false} />`), false);
  assert.equal(asksOpaque(`// an opaque note\n<Canvas style={s} />`), false);
});

test("no canvas asks for an opaque layer upstream would ignore", () => {
  const files = trackedFiles(repoRoot).filter(
    (f) => /\.[jt]sx$/.test(f) && !f.split("/").slice(0, -1).some((d) => /^(node_modules|tests|dist|ios|android)$|^\./.test(d))
  );
  assert.ok(files.includes("components/table/particleLayer.tsx"), "the scan no longer reaches components/");
  assert.deepEqual(
    files.filter((f) => asksOpaque(read(f))),
    []
  );
});

test("the orphaned opaque patch stays removed", () => {
  const locked: string = JSON.parse(read("package-lock.json")).packages["node_modules/@shopify/react-native-skia"].version;
  assert.equal(existsSync(path.join(repoRoot, `patches/@shopify+react-native-skia+${locked}.patch`)), false);
});
