// tests/tooling/checkStrictIndexed.test.ts — the noUncheckedIndexedAccess ratchet
// (config/tsconfig.strictIndexed.json + tools/ci/checkStrictIndexed.mjs) can only
// ever be as strong as its floor. An include list that matches nothing
// typechecks clean, and that is indistinguishable from a real pass unless
// something asserts it is not one — the self-defeating safeguard CLAUDE.md
// forbids.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DEFAULT_CONFIG, REPO_ROOT, areasOf, runStrictIndexedCheck } from "../../tools/ci/checkStrictIndexed.mjs";

// tsconfig `include` globs resolve relative to the config file's own
// directory, so a scratch config has to live inside the repo — an OS temp
// dir would resolve every include pattern against itself instead.
function checkScratch(name: string, contents: object): { ok: boolean; message: string } {
  const configPath = path.join(REPO_ROOT, `scratch.strictIndexed.${name}.json`);
  writeFileSync(
    configPath,
    JSON.stringify({ extends: "./tsconfig.json", compilerOptions: { noUncheckedIndexedAccess: true }, ...contents })
  );
  try {
    return runStrictIndexedCheck(configPath);
  } finally {
    rmSync(configPath, { force: true });
  }
}

describe("noUncheckedIndexedAccess ratchet", () => {
  test("areasOf reads the top-level directory off each include glob", () => {
    assert.deepEqual(areasOf({ include: ["../server/**/*.ts", "../context/**/*.tsx"] }), [
      "server",
      "context",
    ]);
    assert.deepEqual(areasOf({ include: [] }), []);
    assert.deepEqual(areasOf({}), []);
  });

  test("the real config still covers every area it has ever proven clean", () => {
    const config = JSON.parse(readFileSync(path.join(REPO_ROOT, "config/tsconfig.strictIndexed.json"), "utf8"));
    for (const glob of ["../server/**/*.ts", "../context/**/*.tsx"]) assert.ok(config.include.includes(glob), `${glob} left the ratchet`);
    assert.equal(config.exclude, undefined, "an exclude narrows an area without leaving the include list");
    assert.equal(config.files, undefined);
  });

  test("the real config passes today", { timeout: 360_000 }, () => {
    const { ok, message } = runStrictIndexedCheck();
    assert.equal(ok, true, message);
  });

  // Floor, part two: a config that checks nothing must fail, not pass vacuously. The excluded area
  // is the most convincing of these: it is on disk, and tsc exits reporting nothing.
  const vacuous: [string, string, object, RegExp][] = [
    ["the include list is empty", "empty", { include: [] }, /include list is empty/],
    ["an include area matches no files", "noMatch", { include: ["nowhere-under-this-repo/**/*.ts"] }, /matched no files/],
    ["the config excludes every file in an area", "excluded", { include: ["server/**/*.ts"], exclude: ["server/**/*.ts"] }, /matched no files/],
    ["tsc rejects the config outright", "broken", { extends: "./tsconfig.nonexistent.json", include: ["server/**/*.ts"] }, /tsc rejected the config/],
  ];
  for (const [name, file, contents, want] of vacuous) {
    test(`fails when ${name}`, () => {
      const { ok, message } = checkScratch(file, contents);
      assert.equal(ok, false);
      assert.match(message, want);
    });
  }

  // Floor, part two: a deliberately-added unchecked index in a ratcheted
  // area must fail the check, not slip past it.
  test("a compiler that dies without a diagnostic is an error, not a clean area", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "strict-crash-"));
    try {
      const tsc = path.join(dir, "tsc.js");
      writeFileSync(tsc, 'if (process.argv.includes("--showConfig")) console.log(JSON.stringify({ files: ["../server/app.ts", "../context/x.tsx"] })); else { console.error("panic: nil"); process.exit(2); }');
      assert.throws(() => runStrictIndexedCheck(DEFAULT_CONFIG, REPO_ROOT, tsc), /panic: nil/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("fails on a fresh unchecked index in an area it covers, coloured output or not", (t) => {
    const before = process.env.FORCE_COLOR;
    process.env.FORCE_COLOR = "1";
    t.after(() => (before === undefined ? delete process.env.FORCE_COLOR : (process.env.FORCE_COLOR = before)));
    // Dot-prefixed: `node --test` runs test files concurrently, and the two
    // suites that walk the repo root (this one's neighbour typeSuppressions,
    // and handBuiltNodeModulesPaths) skip dot directories. Under any other
    // name, creating and removing this mid-run makes their walks throw ENOENT.
    const fixtureName = ".scratch-strict-indexed-fixture";
    const fixtureDir = path.join(REPO_ROOT, fixtureName);
    mkdirSync(fixtureDir, { recursive: true });
    writeFileSync(
      path.join(fixtureDir, "unchecked.ts"),
      "export function readFirst(xs: number[]): number {\n  return xs[0] + 1;\n}\n"
    );
    try {
      const { ok, message } = checkScratch("newViolation", { include: [`${fixtureName}/**/*.ts`] });
      assert.equal(ok, false);
      assert.match(message, /unchecked\.ts/);
      assert.match(message, /error\(s\) under noUncheckedIndexedAccess/);
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
  });
});
