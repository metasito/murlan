// tests/server/launch.test.ts — the launch switch cannot go back once players exist (docs/operations/HOSTING.md § Before launch).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { atMain, LAUNCHED } from "../helpers/appendOnly.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("a store build, or a launch on main, keeps the switch on", () => {
  assert.equal(typeof LAUNCHED, "boolean");
  assert.ok(LAUNCHED || !read("deploy/oldest-store-protocol").trim(), "a store build exists: set `launched` in deploy/runtime.json");
  const main = atMain("deploy/runtime.json") as { launched?: boolean } | undefined;
  assert.ok(LAUNCHED || !main?.launched, "origin/main is launched: `launched` does not go back to false");
});
