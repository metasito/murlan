import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { moduleEdges } from "../helpers/moduleEdges.ts";
import { trackedFiles } from "../helpers/trackedFiles.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("no lib/ file imports from components/", () => {
  const reachesComponents = (file: string, text: string) => moduleEdges(file, text, { types: true }).filter((e) => e.local && e.to.startsWith("components/")).map((e) => `${e.from} -> ${e.spec}`);
  assert.deepEqual(reachesComponents("lib/x.ts", 'import { A } from "@/components/A";\nexport * from "../components/B";'), ["lib/x.ts -> @/components/A", "lib/x.ts -> ../components/B"]);
  const lib = trackedFiles(repoRoot, "lib").filter((f) => /\.tsx?$/.test(f));
  assert.ok(lib.length > 50, `only ${lib.length} lib files read`);
  assert.deepEqual(lib.flatMap((f) => reachesComponents(f, readFileSync(path.join(repoRoot, f), "utf8"))), []);
});

describe("only what ships is shipped", () => {
  const allowlist = (file: string) =>
    readFileSync(path.join(repoRoot, file), "utf8").split("\n").filter((l) => l && !l.startsWith("#"));

  // The only scripts a build context may carry: postinstall, the Metro helpers
  // metro.config.js requires, and the server image's assembly steps.
  const BUILD_SCRIPTS = [
    "scripts/postinstall.mjs", "scripts/assertNotE2EFast.js", "scripts/moveSourceMaps.mjs",
    "scripts/precompressDist.mjs", "scripts/assemble-server.mjs", "scripts/health.mjs", "scripts/lib/entry.mjs",
    "scripts/metro/minify.js", "scripts/metro/webExport.js", "scripts/metro/workletsVersionOk.js",
    "scripts/metro/ionicons.glyphs.json", "scripts/metro/rnwLeftOut.js", "scripts/metro/rnwStillAnimated.js", "scripts/metro/routerHead.js",
  ];
  const SCRIPT_CONTAINERS = ["scripts", "scripts/lib", "scripts/metro"];
  const allowlistLeaks = (lines: string[]) =>
    lines.filter((l) => l.startsWith("!")).map((l) => l.slice(1)).filter((k) =>
      ["tools", "tests", "docs", ".claude", ".github", ".maestro", ".impeccable"].some((d) => k === d || k.startsWith(`${d}/`)) &&
        !["docs/PRIVACY.md", "docs/TERMS.md"].includes(k) ||
      (k.startsWith("scripts/") && !SCRIPT_CONTAINERS.includes(k) && !BUILD_SCRIPTS.includes(k)),
    );

  test("the Docker and EAS allowlists ship no tooling, tests, docs or agent files", () => {
    // Planted: a bare !docs and one extra script both leak, the named legal
    // page and build script do not.
    assert.deepEqual(
      allowlistLeaks(["*", "!docs", "!docs/PRIVACY.md", "!scripts", "scripts/*", "!scripts/evil.mjs", "!scripts/postinstall.mjs"]),
      ["docs", "scripts/evil.mjs"],
    );
    for (const file of [".dockerignore", ".easignore"]) {
      const lines = allowlist(file);
      assert.equal(lines[0], "*", `${file} is not an allowlist`);
      const kept = lines.filter((l) => l.startsWith("!")).map((l) => l.slice(1));
      assert.deepEqual(allowlistLeaks(lines), [], `${file} ships ${allowlistLeaks(lines)}`);
      // Scripts beyond the named build inputs stay out: a bare !scripts must be
      // immediately narrowed by scripts/*, and every re-included script is a file.
      const bare = lines.indexOf("!scripts");
      assert.ok(bare >= 0 && lines[bare + 1] === "scripts/*", `${file} lets all of scripts/ in`);
      assert.ok(kept.includes("entry.ts"), `${file} drops the package entry point`);
      assert.ok(lines.includes("**/CLAUDE.md"), `${file} ships agent instructions`);
    }
  });

  test("the bundle patterns ship the built fonts, never the variable source or its licence", () => {
    const patterns: string[] = JSON.parse(readFileSync(path.join(repoRoot, "app.json"), "utf8")).expo.assetBundlePatterns;
    const matches = (pattern: string, file: string) =>
      new RegExp(`^${pattern.split("**").map((s) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*")).join(".*")}$`).test(file);
    const bundled = (file: string) => patterns.some((p) => matches(p, file));
    for (const shipped of ["assets/fonts/SpecialGothic_Text.ttf", "assets/fonts/Ionicons.subset.ttf"]) {
      assert.ok(bundled(shipped), `${shipped} is not bundled`);
    }
    for (const bakeInput of ["assets/fonts/SpecialGothic.variable.ttf", "assets/fonts/SpecialGothic.OFL.txt"]) {
      assert.ok(!bundled(bakeInput), `${bakeInput} is a bake input and must not ship`);
    }
    // Planted: the old broad pattern would have shipped the source font.
    assert.ok(matches("assets/fonts/*.ttf", "assets/fonts/SpecialGothic.variable.ttf"));
  });
});
