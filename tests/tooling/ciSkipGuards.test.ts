import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unloaded } from "../helpers/filesRunReporter.mjs";

/**
 * A skip, a filter and a missing file are judged by CI gate over the runners' own results
 * (tests/tooling/testVerdict.test.ts). What stays here is what those results cannot say: a file
 * no runner loaded.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const readRepoFile = (...parts: string[]) => readFileSync(path.join(repoRoot, ...parts), "utf8");

test("a test file the run never loaded fails it by name", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "files-run-"));
  try {
    mkdirSync(path.join(dir, "tests", "engine"), { recursive: true });
    for (const f of [
      ["tests", "a.test.ts"],
      ["tests", "engine", "b.test.ts"],
      ["tests", "engine", "c.test.tsx"],
    ]) {
      writeFileSync(path.join(dir, ...f), "");
    }
    assert.deepEqual(unloaded([path.join(dir, "tests", "a.test.ts")], dir), [["tests", "engine", "b.test.ts"].join("/")]);
    assert.deepEqual(unloaded([path.join(dir, "tools", "x.mjs")], dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("npm test fails when a test file never loaded", () => {
  const scripts = JSON.parse(readRepoFile("package.json")).scripts;
  test("a glob matching nothing fails it", () => {
    const args = (scripts.test as string).split(" ").slice(1, -1);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    delete env.MURLAN_TEST_RESULTS;
    const run = spawnSync(process.execPath, [...args, "tests/**/no-such-*.test.ts"], {
      cwd: repoRoot,
      env,
      encoding: "utf8",
    });
    assert.notEqual(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stderr, /no test file loaded at all/);
  });
});
