import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { moduleEdges } from "../helpers/moduleEdges.ts";
import { trackedFiles } from "../helpers/trackedFiles.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function looseTests(files: string[]): string[] {
  return files.filter((f) => /^tests\/[^/]+\.test\.tsx?$/.test(f));
}

const under = (p: string) => `tests/${p}`;
const inServer = (p: string) => `server/${p}`;
const NAMED_TEST = /(?<![\w/.-])tests\/[\w./-]+\.(?:test|spec)\.tsx?/g;

const SHORTHAND = /(?<![\w/.-])tests\/[A-Za-z][\w-]*(?![\w/-]|\.\w)/g;

function shorthandNotAFolder(files: [string, string][], folders: string[]): string[] {
  return files.flatMap(([file, src]) =>
    [...src.matchAll(SHORTHAND)].filter(([p]) => !folders.includes(p)).map(([p]) => `${file} -> ${p}`),
  );
}

function danglingTestPaths(files: [string, string][], exists: (p: string) => boolean): string[] {
  return files.flatMap(([file, src]) =>
    [...src.matchAll(NAMED_TEST)].filter(([p]) => !exists(p)).map(([p]) => `${file} -> ${p}`),
  );
}

const SERVER_ROOT_FILES = ["server/index.ts", "server/app.ts", "server/CLAUDE.md"];
const NAMED_SERVER_FILE = /(?<![\w/.-])server\/[\w./-]+\.(?:ts|html)\b/g;

function looseServerFiles(files: string[]): string[] {
  return files.filter((f) => /^server\/[^/]+$/.test(f) && !SERVER_ROOT_FILES.includes(f));
}

function danglingServerPaths(files: [string, string][], exists: (p: string) => boolean): string[] {
  return files.flatMap(([file, src]) =>
    [...src.matchAll(NAMED_SERVER_FILE)].filter(([p]) => !exists(p)).map(([p]) => `${file} -> ${p}`),
  );
}

const inLib = (p: string) => `lib/${p}`;
const NAMED_LIB_FILE = /(?<![\w/.@-])lib\/[\w./-]+\.tsx?\b/g;
const FICTIONAL_LIB_FILES = [inLib("x.ts"), inLib("nowhere.ts")];

function danglingLibPaths(files: [string, string][], exists: (p: string) => boolean): string[] {
  return files.flatMap(([file, src]) =>
    [...src.matchAll(NAMED_LIB_FILE)].filter(([p]) => !exists(p) && !FICTIONAL_LIB_FILES.includes(p)).map(([p]) => `${file} -> ${p}`),
  );
}

describe("the repository layout (#1131)", () => {
  const tests = trackedFiles(repoRoot, "tests");

  test("every test file sits in a folder under tests/, none at its top", () => {
    assert.ok(tests.length > 200, `only ${tests.length} files tracked under tests/`);
    assert.deepEqual(looseTests(tests), []);
    assert.deepEqual(
      looseTests([under("x.test.ts"), under("y.test.tsx"), under("engine/deal.test.ts"), under("helpers.ts")]),
      [under("x.test.ts"), under("y.test.tsx")],
    );
  });

  test("every test path a file under tests/ names exists", () => {
    const sources = tests
      .filter((f) => /\.(tsx?|mjs|js)$/.test(f))
      .map((f): [string, string] => [f, readFileSync(path.join(repoRoot, f), "utf8")]);
    assert.ok(sources.some(([, src]) => src.match(NAMED_TEST) !== null), "the scan finds no test path to check");
    assert.deepEqual(danglingTestPaths(sources, (p) => existsSync(path.join(repoRoot, p))), []);
    assert.deepEqual(
      danglingTestPaths([["a.ts", `see ${under("engine/gone.test.ts")} and tools/loop/${under("x.test.ts")}`]], () => false),
      [`a.ts -> ${under("engine/gone.test.ts")}`],
    );
  });

  test("a bare tests/<name> pointer names a folder, never a test that moved into one", () => {
    const folders = [...new Set(tests.map((f) => f.split("/").slice(0, 2).join("/")))].filter((p) => !p.includes("."));
    const sources = trackedFiles(repoRoot, ".", ":!docs/plans", ":!docs/research", ":!docs/specs", ":!docs/design")
      .filter((f) => /\.(tsx?|mjs|cjs|js|md|ya?ml|json)$/.test(f))
      .map((f): [string, string] => [f, readFileSync(path.join(repoRoot, f), "utf8")]);
    assert.ok(folders.includes(under("engine")) && folders.includes(under("native")), `folders: ${folders}`);
    assert.ok(sources.some(([, src]) => src.match(SHORTHAND) !== null), "the scan finds no shorthand to check");
    assert.deepEqual(shorthandNotAFolder(sources, folders), []);
    assert.deepEqual(
      shorthandNotAFolder(
        [["a.ts", `see ${under("hooksLint")}, ${under("native")}/x, ${under("engine")}. Or ${under("spacingLint")}.`]],
        [under("engine")],
      ),
      [`a.ts -> ${under("hooksLint")}`, `a.ts -> ${under("spacingLint")}`],
    );
  });

  const server = trackedFiles(repoRoot, "server");

  test("only index.ts, app.ts and the directory's CLAUDE.md sit at the top of server/; everything else is in a folder", () => {
    for (const f of SERVER_ROOT_FILES) assert.ok(server.includes(f), `${f} is missing`);
    assert.ok(server.length > 60, `only ${server.length} files tracked under server/`);
    assert.deepEqual(looseServerFiles(server), []);
    assert.deepEqual(
      looseServerFiles(["server/index.ts", "server/app.ts", inServer("stray.ts"), "server/game/gameRoom.ts", "server/notes.md"]),
      [inServer("stray.ts"), "server/notes.md"],
    );
  });

  test("every server/ file path named in code exists", () => {
    const sources = trackedFiles(repoRoot, ".")
      .filter((f) => /\.(tsx?|mjs|cjs|js|json|ya?ml)$/.test(f))
      .map((f): [string, string] => [f, readFileSync(path.join(repoRoot, f), "utf8")]);
    assert.ok(
      sources.some(([, src]) => [...src.matchAll(NAMED_SERVER_FILE)].some(([p]) => p.startsWith("server/game/"))),
      "the scan finds no server path to check",
    );
    assert.deepEqual(danglingServerPaths(sources, (p) => existsSync(path.join(repoRoot, p))), []);
    assert.deepEqual(
      danglingServerPaths([["a.ts", `see ${inServer("gameRoom.ts")}, ../${inServer("x.ts")} and tests/${inServer("y.ts")}`]], () => false),
      [`a.ts -> ${inServer("gameRoom.ts")}`],
    );
  });

  const lib = trackedFiles(repoRoot, "lib");

  test("every lib/ file path named in code or current docs exists", () => {
    const sources = trackedFiles(repoRoot, ".", ":!docs/plans", ":!docs/research", ":!docs/specs", ":!docs/design")
      .filter((f) => /\.(tsx?|mjs|cjs|js|json|ya?ml|md)$/.test(f))
      .map((f): [string, string] => [f, readFileSync(path.join(repoRoot, f), "utf8")]);
    assert.ok(
      sources.some(([, src]) => [...src.matchAll(NAMED_LIB_FILE)].some(([p]) => p.startsWith("lib/game/"))),
      "the scan finds no lib path to check",
    );
    assert.deepEqual(danglingLibPaths(sources, (p) => existsSync(path.join(repoRoot, p))), []);
    assert.deepEqual(
      danglingLibPaths([["a.ts", `see ${inLib("gameEngine.ts")}, ${inLib("x.ts")}, ../${inLib("w.ts")}, @/${inLib("y.ts")} and node_modules/${inLib("z.ts")}`]], () => false),
      [`a.ts -> ${inLib("gameEngine.ts")}`],
    );
  });

  test("no lib/ file imports from components/", () => {
    const scanned = lib.filter((f) => /\.tsx?$/.test(f));
    const imports = scanned.flatMap((f) => moduleEdges(f, readFileSync(path.join(repoRoot, f), "utf8"), { types: true }));
    const reachesComponents = (edges: typeof imports) => edges.filter((e) => e.local && e.to.startsWith("components/")).map((e) => `${e.from} -> ${e.spec}`);
    assert.deepEqual(reachesComponents(moduleEdges("lib/x.ts", 'import { A } from "@/components/A";\nexport * from "../components/B";')), ["lib/x.ts -> @/components/A", "lib/x.ts -> ../components/B"]);
    assert.ok(imports.length > 100, "the scan finds almost no imports");
    assert.deepEqual(
      reachesComponents(imports),
      [],
    );
  });
});

describe("runtime, tooling, tests, docs and agent files stay separated", () => {
  const RUNTIME = ["app", "components", "context", "lib", "locales", "modules", "shared", "server", "assets", "public"];
  const TOOLING = ["tools", "scripts"];
  const allowlist = (file: string) =>
    readFileSync(path.join(repoRoot, file), "utf8").split("\n").filter((l) => l && !l.startsWith("#"));

  test("no markdown or test files live in runtime folders, except nested CLAUDE.md entry points", () => {
    const runtime = RUNTIME.flatMap((d) => trackedFiles(repoRoot, d));
    assert.ok(runtime.length > 500, `only ${runtime.length} runtime files tracked`);
    const stray = runtime.filter((f) => (f.endsWith(".md") && !f.endsWith("/CLAUDE.md")) || /\.(test|spec)\.tsx?$/.test(f));
    assert.deepEqual(stray, []);
    // Planted: the filter catches a doc and a test in runtime, spares the entry point.
    const planted = ["assets/x/README.md", "components/x.test.tsx", "components/CLAUDE.md", "lib/x.ts"];
    assert.deepEqual(
      planted.filter((f) => (f.endsWith(".md") && !f.endsWith("/CLAUDE.md")) || /\.(test|spec)\.tsx?$/.test(f)),
      ["assets/x/README.md", "components/x.test.tsx"],
    );
  });

  test("assets/ holds only shipped media, never docs or bake inputs", () => {
    const assets = trackedFiles(repoRoot, "assets");
    assert.ok(assets.length > 200, `only ${assets.length} assets tracked`);
    // The variable source font + licence stay for now: moving a binary needs a real
    // git push, not the snapshot/API path this PR was raised through. Named, not silent.
    const named = ["assets/fonts/SpecialGothic.variable.ttf", "assets/fonts/SpecialGothic.OFL.txt"];
    assert.deepEqual(assets.filter((f) => (/\.(md|txt|py|sh)$/.test(f) || f.includes(".variable.")) && !named.includes(f)), []);
  });

  // The only scripts a build context may carry: postinstall, the Metro helpers
  // metro.config.js requires, and the server image's assembly steps.
  const BUILD_SCRIPTS = [
    "scripts/postinstall.mjs", "scripts/assertNotE2EFast.js", "scripts/moveSourceMaps.mjs",
    "scripts/precompressDist.mjs", "scripts/assemble-server.mjs", "scripts/lib/entry.mjs",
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

  test("every top-level entry is classified, and the map names the classes", () => {
    const classified = new Set([
      ...RUNTIME, ...TOOLING, "tests", "docs", ".claude", ".github", ".maestro", ".impeccable",
      "deploy", "patches", "plugins",
    ]);
    // A top-level entry is a folder when a tracked file lives under it; root
    // files are the rest. Splitting on "/" alone cannot tell them apart.
    const unclassifiedDirs = (files: string[]) =>
      [...new Set(files.filter((f) => f.includes("/")).map((f) => f.split("/")[0]))].filter((d) => !classified.has(d));
    assert.deepEqual(unclassifiedDirs(["junk/x.ts", "README.md", "lib/x.ts"]), ["junk"]);
    const files = trackedFiles(repoRoot, ".");
    assert.deepEqual(unclassifiedDirs(files), [], "unclassified top-level folder");
    const rootFiles = files.filter((f) => !f.includes("/"));
    assert.ok(rootFiles.length > 10, `only ${rootFiles.length} root files classified`);
    const readme = readFileSync(path.join(repoRoot, "README.md"), "utf8");
    for (const name of [...RUNTIME, ...TOOLING, "tests", "docs", ".claude"]) {
      assert.ok(readme.includes(`\`${name}/\``), `README.md map does not name ${name}/`);
    }
  });
});
