// tests/tooling/distFresh.test.ts — a stamped bundle is reused only while the
// tree and the inlined env still match the export that made it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { distIsFresh, inlinedEnv, writeStamp } from "../../scripts/dev/distFresh.mjs";

const INPUTS = ["app", "entry.ts"];

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "dist-fresh-"));
  const dist = path.join(root, "dist");
  mkdirSync(path.join(root, "app"), { recursive: true });
  mkdirSync(dist, { recursive: true });
  writeFileSync(path.join(root, "app", "index.tsx"), "export default null;\n");
  writeFileSync(path.join(root, "entry.ts"), "import './app';\n");
  writeFileSync(path.join(dist, "index.html"), "<html></html>\n");
  return { root, dist };
}

test("a stamped bundle newer than every input is fresh", () => {
  const { root, dist } = fixture();
  writeStamp(dist, Date.now() + 60_000, {});
  assert.equal(distIsFresh(root, dist, {}, INPUTS), true);
});

test("no stamp, no index, or a corrupt stamp is stale", () => {
  const { root, dist } = fixture();
  assert.equal(distIsFresh(root, dist, {}, INPUTS), false);
  writeFileSync(path.join(dist, ".murlan-build-stamp.json"), "not json");
  assert.equal(distIsFresh(root, dist, {}, INPUTS), false);
});

test("an input edited after the export started is stale", () => {
  const { root, dist } = fixture();
  const startedAt = Date.now();
  writeStamp(dist, startedAt, {});
  const later = new Date(startedAt + 60_000);
  utimesSync(path.join(root, "app", "index.tsx"), later, later);
  assert.equal(distIsFresh(root, dist, {}, INPUTS), false);
});

test("a file added after the export started is stale, through its directory", () => {
  const { root, dist } = fixture();
  const startedAt = Date.now();
  writeStamp(dist, startedAt, {});
  writeFileSync(path.join(root, "app", "new.tsx"), "export default null;\n");
  const later = new Date(startedAt + 60_000);
  utimesSync(path.join(root, "app"), later, later);
  assert.equal(distIsFresh(root, dist, {}, INPUTS), false);
});

test("a different inlined env is stale; unrelated env is not", () => {
  const { root, dist } = fixture();
  writeStamp(dist, Date.now() + 60_000, { EXPO_PUBLIC_E2E_FAST: "1" });
  assert.equal(distIsFresh(root, dist, {}, INPUTS), false);
  assert.equal(distIsFresh(root, dist, { EXPO_PUBLIC_E2E_FAST: "1", PORT: "5000" }, INPUTS), true);
});

test("inlinedEnv keeps only EXPO_PUBLIC_* and sorts them", () => {
  assert.deepEqual(inlinedEnv({ B: "1", EXPO_PUBLIC_Z: "z", EXPO_PUBLIC_A: "a" }), {
    EXPO_PUBLIC_A: "a",
    EXPO_PUBLIC_Z: "z",
  });
});

test("the boot path never pays for npx or a cache wipe", async () => {
  const { readFileSync } = await import("node:fs");
  const root = path.resolve(import.meta.dirname, "..", "..");
  const server = readFileSync(path.join(root, "scripts", "dev", "e2e-server.mjs"), "utf8");
  assert.ok(!server.includes('"npx"'), "e2e-server spawns npx instead of the installed expo CLI");
  assert.ok(!server.includes('"--clear"'), "e2e-server wipes the Metro cache; metro.config.js keys it on the inlined env");
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  for (const [name, cmd] of Object.entries<string>(pkg.scripts)) {
    assert.ok(!cmd.includes("npx expo"), `${name} goes through npx; npm already puts expo on PATH`);
  }
});
