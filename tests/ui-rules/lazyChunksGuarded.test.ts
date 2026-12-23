// tests/ui-rules/lazyChunksGuarded.test.ts — a chunk that fails to load throws where it is rendered,
// and unguarded it takes the whole screen: every lazily loaded piece sits inside `SkiaLoadFailed`.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { blankCommentsAndStrings, clientSources, sourcesUnder } from "../helpers/sourceScan.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The lazy components `source` declares and renders outside the boundary. */
function unguarded(source: string): string[] {
  const code = blankCommentsAndStrings(source);
  const names = [...code.matchAll(/\bconst\s+(\w+)\s*=\s*(?:React\.)?(?:lazy|skiaPiece)\b/g)].map((m) => m[1]!);
  const outside = code.replace(/<SkiaLoadFailed\b[\s\S]*?<\/SkiaLoadFailed>/g, "");
  return names.filter((name) => new RegExp(`<${name}\\b`).test(outside));
}

test("every lazily loaded component is rendered inside the boundary", () => {
  const lazy = [...clientSources(repoRoot), ...sourcesUnder(repoRoot, ["context"])].filter(([, src]) =>
    /=\s*(?:React\.)?(?:lazy|skiaPiece)\b/.test(blankCommentsAndStrings(src))
  );
  assert.deepEqual(
    lazy.map(([file]) => file).sort(),
    ["components/CaptureSlot.web.tsx", "components/table/FanGlossSlot.web.tsx", "components/table/feltSkia.web.tsx", "components/table/particleLayer.web.tsx"],
    "a new lazy chunk is listed here once its failure has been thought about"
  );
  assert.deepEqual(lazy.flatMap(([file, src]) => unguarded(src).map((name) => `${file}: ${name}`)), []);
});

test("probe: a piece outside the boundary is named, and one inside is not", () => {
  const declared = `const A = lazy(() => import("./a")); const B = skiaPiece((m) => m.b);`;
  assert.deepEqual(unguarded(`${declared} <><Suspense><A /></Suspense><SkiaLoadFailed onFail={() => f()}><B /></SkiaLoadFailed></>`), ["A"]);
});
