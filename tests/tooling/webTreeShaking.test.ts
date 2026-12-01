// metro.config.js turns Expo's tree shaking on for a web export and leaves native and dev bundling alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
