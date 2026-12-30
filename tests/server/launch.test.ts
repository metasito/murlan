// tests/server/launch.test.ts — before launch there is one version of everything and one migration
// (docs/operations/HOSTING.md § Before launch), and the switch cannot stay off, or go back, once players exist.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { atMain, LAUNCHED } from "../helpers/appendOnly.ts";
import { INSTANCE_PROTOCOL_VERSION } from "../../server/game/instanceMessages.ts";
import { OFFLINE_SAVE_VERSION } from "../../lib/offlineSave.ts";
import { SETTINGS_VERSION } from "../../lib/settingsEnvelope.ts";
import { GAME_SCHEMA_VERSION, OLDEST_GAME_SCHEMA_VERSION } from "../../shared/persistedEnvelope.ts";
import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION } from "../../shared/protocol.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("a store build, or a launch on main, keeps the switch on", () => {
  assert.equal(typeof LAUNCHED, "boolean");
  assert.ok(LAUNCHED || !read("deploy/oldest-store-protocol").trim(), "a store build exists: set `launched` in deploy/runtime.json");
  const main = atMain("deploy/runtime.json") as { launched?: boolean } | undefined;
  assert.ok(LAUNCHED || !main?.launched, "origin/main is launched: `launched` does not go back to false");
});

test("before launch every version is 1 and there is one migration", { skip: LAUNCHED }, () => {
  const versions = {
    PROTOCOL_VERSION,
    MIN_PROTOCOL_VERSION,
    GAME_SCHEMA_VERSION,
    OLDEST_GAME_SCHEMA_VERSION,
    INSTANCE_PROTOCOL_VERSION,
    OFFLINE_SAVE_VERSION,
    SETTINGS_VERSION,
  };
  assert.deepEqual(versions, Object.fromEntries(Object.keys(versions).map((name) => [name, 1])));
  const fix = "fold it into migrations/0000_baseline.sql (`npm run regen`; hand-written SQL goes below its `-- custom:` line)";
  assert.deepEqual(readdirSync(path.join(root, "migrations")).filter((f) => f.endsWith(".sql")), ["0000_baseline.sql"], fix);
  assert.equal(JSON.parse(read("migrations/meta/_journal.json")).entries.length, 1, fix);
});
