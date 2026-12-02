// metro.config.js turns Expo's tree shaking on for a web export and leaves native and dev bundling alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const VARIABLES = ["EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH", "EXPO_UNSTABLE_TREE_SHAKING"];

const READ = [
  "process.argv.push(...JSON.parse(process.env.ARGV));",
  'const config = require("./metro.config.js");',
  'if (!config.resolver) throw new Error("metro.config.js exported no resolver");',
  "console.log(JSON.stringify(JSON.parse(process.env.NAMES).map((name) => process.env[name] ?? null)));",
].join("\n");

function shakingFor(argv: string[]): (string | null)[] {
  const env: NodeJS.ProcessEnv = { ...process.env, ARGV: JSON.stringify(argv), NAMES: JSON.stringify(VARIABLES) };
  for (const name of VARIABLES) delete env[name];
  const run = spawnSync(process.execPath, ["-e", READ], { cwd: repoRoot, env, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout.trim().split("\n").at(-1)!);
}

test("turns tree shaking on for a web export", () => {
  assert.deepEqual(shakingFor(["export", "--platform", "web"]), ["1", "1"]);
});

test("leaves native and dev bundling alone", () => {
  for (const argv of [["export:embed", "--platform", "ios"], ["export", "--platform", "android"], ["start"]]) {
    assert.deepEqual(shakingFor(argv), [null, null], argv.join(" "));
  }
});

const require = createRequire(import.meta.url);
const { configureExport } = require("../../scripts/metro/webExport.js") as {
  configureExport: (argv: string[], env: Record<string, string | undefined>, warn: (message: string) => void) => void;
};

function configured(argv: string[]) {
  const env: Record<string, string | undefined> = {};
  const warnings: string[] = [];
  configureExport(argv, env, (m) => warnings.push(m));
  return { shaken: VARIABLES.map((name) => env[name] ?? null), warnings };
}

test("reads the platform from all three spellings", () => {
  for (const platform of [["--platform", "web"], ["--platform=web"], ["-p", "web"]]) {
    assert.deepEqual(configured(["export", ...platform]), { shaken: ["1", "1"], warnings: [] }, platform.join(" "));
  }
});

test("a web spelling counts wherever it sits in the argv", () => {
  assert.deepEqual(configured(["export", "--output-dir", "dist", "-p", "web", "--source-maps"]).shaken, ["1", "1"]);
});

test("other platforms and non-export commands are left alone without a warning", () => {
  for (const argv of [["export", "-p", "ios"], ["export", "--platform=android"], ["export", "--platform", "all"], ["start", "--web"], ["export:embed", "--platform", "ios"]]) {
    assert.deepEqual(configured(argv), { shaken: [null, null], warnings: [] }, argv.join(" "));
  }
});

test("an export with no platform warns and does not shake", () => {
  const { shaken, warnings } = configured(["export", "--output-dir", "dist"]);
  assert.deepEqual(shaken, [null, null]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /--platform/);
});

test("a trailing platform flag with no value is no platform", () => {
  for (const argv of [["export", "-p"], ["export", "--platform"], ["export", "-p", "--source-maps"]]) {
    const { shaken, warnings } = configured(argv);
    assert.deepEqual(shaken, [null, null], argv.join(" "));
    assert.equal(warnings.length, 1, argv.join(" "));
  }
});
