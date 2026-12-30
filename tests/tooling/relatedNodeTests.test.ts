import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { NEAR_CAP, nodeTestsFor, SLOW } from "../../tools/agent/related-node-tests.mjs";
import { trackedFiles } from "../helpers/trackedFiles.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

describe("the node tests that can see a change", () => {
  const src: Record<string, string> = {
    "lib/a.ts": "export const a = 1;",
    "lib/b.ts": 'export { a } from "@/lib/a";',
    "docs/A.md": "",
    "tests/engine/direct.test.ts": 'import { a } from "../../lib/a.ts";',
    "tests/engine/through.test.ts": 'import { a } from "../../lib/b.ts";',
    "tests/tooling/names.test.ts": 'readFileSync("docs/A.md")',
    "tests/tooling/lists.test.ts": 'trackedFiles(root, "lib")',
    "tests/engine/far.test.ts": "",
    "tests/integration/db.test.ts": 'import { a } from "../../lib/a.ts";',
    "tests/native/x.test.tsx": 'import { a } from "@/lib/a";',
  };
  const of = (...changed: string[]) => nodeTestsFor({ changed, files: Object.keys(src), source: (f) => src[f]! });

  test("a module: its importers, closest first, and the scans of its folder", () => {
    assert.deepEqual(of("lib/a.ts"), { near: ["tests/engine/direct.test.ts", "tests/engine/through.test.ts"], scans: ["tests/tooling/lists.test.ts"] });
  });
  test("a doc: the test that names it", () => assert.deepEqual(of("docs/A.md"), { near: ["tests/tooling/names.test.ts"], scans: [] }));
  test("a changed test comes first", () => assert.equal(of("lib/a.ts", "tests/engine/far.test.ts").near[0], "tests/engine/far.test.ts"));
  test("no change, no test", () => assert.deepEqual(of(), { near: [], scans: [] }));

  test("every scan left to CI for its time still exists", () => {
    const names = new Set(trackedFiles(repoRoot).map((f) => path.basename(f, ".test.ts")));
    assert.deepEqual([...SLOW].filter((name) => !names.has(name)), []);
  });

  test("this repository's own graph resolves", () => {
    const files = trackedFiles(repoRoot).filter((f) => existsSync(path.join(repoRoot, f)));
    const real = nodeTestsFor({ changed: ["lib/game/bot.ts"], files, source: (f) => readFileSync(path.join(repoRoot, f), "utf8") });
    assert.ok(real.near.slice(0, NEAR_CAP).includes("tests/bots/botCardMemory.test.ts"));
  });

  test("a scan that lists files through a helper, or lists the whole repository", () => {
    const files = trackedFiles(repoRoot).filter((f) => existsSync(path.join(repoRoot, f)));
    const scans = (f: string) => nodeTestsFor({ changed: [f], files, source: (p) => readFileSync(path.join(repoRoot, p), "utf8") }).scans.map((p) => path.basename(p, ".test.ts"));
    for (const [changed, want] of Object.entries({ "server/game/gameTurn.ts": ["transactionScan", "docReferences"], "lib/game/bot.ts": ["libGameBoundary"], "components/GameTable.tsx": ["a11yLabels", "noFeather", "touchTargets", "docReferences"] })) {
      const got = scans(changed);
      assert.deepEqual(want.filter((name) => !got.includes(name)), [], changed);
    }
  });
});
