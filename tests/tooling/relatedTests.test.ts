import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import ts from "typescript";
import { minimatch } from "minimatch";
import { localPath } from "../helpers/specifiers.ts";
import { capNear, listedTests, LOCAL_PROJECTS, localProjectOf, NATIVE_TEST, nearTests, onLocalProjects } from "../../tools/agent/related-tests.mjs";

const repoRoot = resolve(import.meta.dirname, "..", "..");
const T = (n: string) => `tests/native/${n}.test.tsx`;
const src: Record<string, string> = {
  [T("particleLayerWeb")]: "import { ParticleLayer } from '@/components/table/particleLayer.web';",
  [T("scorePill")]: "import { GameTable } from '@/components/GameTable';",
  [T("screenShake")]: "import { GameTable } from '@/components/GameTable';",
  [T("soundAssets")]: "import { fonts } from '@/lib/device/fonts';",
};
const near = (changed: string[], related = Object.keys(src)) => nearTests({ changed, related, source: (f) => src[f] ?? "" });

describe("the native tests a change reaches first", () => {
  test("#1265: named after the module, reached only through GameTable", () =>
    assert.deepEqual(near(["components/table/scorePill.tsx"]), [T("scorePill")]));
  test("#1256: named after the module, which its fixture does not import", () => assert.deepEqual(near(["lib/device/soundAssets.ts"]), [T("soundAssets")]));
  test("#1257: imports the changed platform file", () =>
    assert.deepEqual(near(["components/table/particleLayer.web.tsx"]), [T("particleLayerWeb")]));
  test("a name match jest's graph does not reach is dropped", () => assert.deepEqual(near(["lib/screenShake.ts"], [T("scorePill")]), []));
  test("a changed test file always runs", () => assert.deepEqual(near([T("brandNew")], []), [T("brandNew")]));
  test("the command agent:check runs selects jest projects only through onLocalProjects", () => {
    const script = readFileSync(new URL("../../tools/agent/related-tests.mjs", import.meta.url), "utf8");
    assert.equal(script.match(/--selectProjects/g)?.length, 1);
    assert.equal(script.match(/\[jest, \.\.\.onLocalProjects\(/g)?.length, 2);
  });
  test("changed tests come first, then tests named after a changed module, then importers", () => {
    const importer: Record<string, string> = { [T("alpha")]: "import { z } from '@/lib/theme';" };
    const got = nearTests({ changed: [T("omega"), "lib/theme.ts"], related: [T("alpha"), T("theme")], source: (f) => importer[f] ?? "" });
    assert.deepEqual(got, [T("omega"), T("theme"), T("alpha")]);
  });
});

describe("a native test that reads source by path", () => {
  const reads = JSON.parse(readFileSync(join(repoRoot, "tests/native/reads.json"), "utf8")) as Record<string, string[]>;
  test("is reached by a change to any file it reads, though jest's graph never imports one", () => {
    assert.deepEqual(nearTests({ changed: ["components/table/seats.tsx"], related: [], source: () => "", reads }), [T("tableTextContrast")]);
    assert.deepEqual(nearTests({ changed: ["lib/theme.ts"], related: [], source: () => "", reads }), []);
  });
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot, encoding: "utf8" }).split("\0").filter(Boolean);
  test("names tests that exist and globs that read tracked files", () => {
    for (const [file, globs] of Object.entries(reads)) {
      assert.ok(tracked.includes(file), `${file} is not a tracked test`);
      if (file === T("tableTextContrast")) assert.match(readFileSync(join(repoRoot, file), "utf8"), /readsOf\(/, `${file} enumerates its files from somewhere else`);
      for (const glob of globs) assert.ok(tracked.some((f) => minimatch(f, glob)), `${file}: ${glob} reads no tracked file`);
    }
  });
  /** The files among `sources` (path to text) that import `fs`, by `import`, `require` or `import()`, directly or through a relative or `@/` import. */
  function fsReaders(sources: Map<string, string>): string[] {
    const imports = (f: string) => ts.preProcessFile(sources.get(f)!, true, true).importedFiles.map(({ fileName }) => fileName);
    const resolve = (from: string, spec: string) => {
      const base = localPath(from, spec) ?? undefined;
      return base === undefined ? undefined : ["", ".tsx", ".ts", ".js", "/index.tsx", "/index.ts"].map((e) => base + e).find((f) => sources.has(f));
    };
    const reaches = (start: string) => {
      const seen = new Set<string>();
      for (const queue = [start]; queue.length; ) {
        const f = queue.pop()!;
        if (seen.has(f)) continue;
        seen.add(f);
        for (const spec of imports(f)) {
          if (/^(node:)?fs(\/promises)?$/.test(spec)) return true;
          const next = resolve(f, spec);
          if (next) queue.push(next);
        }
      }
      return false;
    };
    return [...sources.keys()].filter((f) => NATIVE_TEST.test(f) && reaches(f));
  }
  test("a native test that reads files from disk, itself or through a helper, is in the manifest", () => {
    const sources = new Map(tracked.filter((f) => /\.(tsx?|m?js)$/.test(f)).map((f) => [f, readFileSync(join(repoRoot, f), "utf8")]));
    assert.deepEqual(fsReaders(sources).filter((f) => !(f in reads)), [], "list the files these read in tests/native/reads.json");
  });
  test("a read is seen however it is spelled", () => {
    const helper = 'import { readFileSync } from "node:fs";\nexport const read = (f: string) => readFileSync(f, "utf8");';
    const planted = new Map([
      [T("viaImport"), 'import { readFileSync } from "fs";'],
      [T("viaRequire"), 'const fs = require("fs");'],
      [T("viaPromises"), 'import { readFile } from "node:fs/promises";'],
      [T("viaHelper"), 'import { sourcesRead } from "../helpers/reader";'],
      [T("viaDeepHelper"), 'import { x } from "../helpers/outer";'],
      [T("viaAlias"), 'import { sourcesRead } from "@/tests/helpers/reader";'],
      [T("clean"), 'import { render } from "../helpers/plain";'],
      ["tests/helpers/reader.ts", helper],
      ["tests/helpers/outer.ts", 'export { read as x } from "./reader";'],
      ["tests/helpers/plain.ts", "export const render = 1;"],
    ]);
    assert.deepEqual(fsReaders(planted).sort(), ["viaAlias", "viaDeepHelper", "viaHelper", "viaImport", "viaPromises", "viaRequire"].map(T).sort());
  });
});

describe("what native:related runs and what it leaves to CI", () => {
  test("a widely imported module runs ten files, highest priority first, and names the rest", () => {
    const importers = Array.from({ length: 12 }, (_, i) => T(`imp${String(i).padStart(2, "0")}`));
    const tests = nearTests({ changed: [T("own"), "lib/device/fonts.ts"], related: importers, source: () => "from '@/lib/device/fonts'" });
    const { run, left } = capNear(tests);
    assert.equal(run.length, 10);
    assert.deepEqual(run.slice(0, 2), [T("own"), T("imp00")]);
    assert.equal(left, "… 3 more left to ci.yml native");
    assert.deepEqual(capNear([T("one")]), { run: [T("one")], left: null });
  });
  test("a project runs locally unless a local project already matches its files", () => {
    type Project = { displayName: string; testMatch: string[] };
    const { projects } = createRequire(import.meta.url)("../../jest.config.js") as { projects: Project[] };
    const positive = (p: Project) => p.testMatch.filter((g) => !g.startsWith("!"));
    const local = projects.filter((p) => LOCAL_PROJECTS.includes(p.displayName));
    const unreached = projects.filter((p) => !positive(p).every((g) => local.some((l) => positive(l).includes(g))));
    assert.deepEqual(unreached.map((p) => p.displayName), []);
  });
  test("every native test runs, and is budgeted, under the project jest.config.js gives it", () => {
    const selected = onLocalProjects(["--listTests"]);
    assert.equal(selected[0], "--listTests");
    for (const [file, project] of [[T("scorePill"), "ios"], ["tests/native/botMoveCost.compiled.test.tsx", "compiled"]]) {
      assert.equal(localProjectOf(join(repoRoot, file)), project);
      assert.ok(selected.slice(selected.indexOf("--selectProjects") + 1).includes(project), `${file}: ${project} not selected`);
    }
  });
  test("--listTests output keeps only paths, repo-relative and posix", () => {
    const out = ["Running one project: ios", join(repoRoot, "tests", "native", "a.test.tsx"), "", `${join(repoRoot, "tests", "native", "b.test.tsx")} `].join("\r\n");
    assert.deepEqual(listedTests(out, repoRoot), [T("a"), T("b")]);
  });
});

test("a native test importing a changed module by any path mapping is near it, not only by `@/`", () => {
  const source = (t: string) => (t === "a.test.tsx" ? "import x from '@shared/http';" : t === "b.test.tsx" ? "import x from '@/lib/theme';" : "");
  const related = ["a.test.tsx", "b.test.tsx"];
  assert.deepEqual(nearTests({ changed: ["shared/http.ts"], related, source }), ["a.test.tsx"]);
  assert.deepEqual(nearTests({ changed: ["lib/theme.ts"], related, source }), ["b.test.tsx"]);
});
