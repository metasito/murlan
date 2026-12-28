import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { moduleEdges } from "../helpers/moduleEdges.ts";
import { closeDatabase, DatabaseNotOpenError, openDatabase, pool } from "../../server/store/db.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// Integration tests boot the real server. That is only possible if every server
// module loads under Node's own loader — docs/agents/checks.md.
// index.ts is excluded: importing it binds a port and installs signal handlers.
const MODULES = readdirSync(path.join(repoRoot, "server"), { recursive: true, encoding: "utf8" })
  .map((f) => f.split(path.sep).join("/"))
  .filter((f) => f.endsWith(".ts") && f !== "index.ts")
  .map((f) => f.slice(0, -3));

assert.ok(MODULES.length > 0, "no server modules found — the derived list is empty");

for (const name of MODULES) {
  test(`server/${name}.ts is loadable by plain Node`, async () => {
    const mod = await import(`../../server/${name}.ts`);
    assert.ok(mod, `server/${name}.ts failed to load`);
  });
}

// lib/ is mostly client code — react-native, expo-*, AsyncStorage — but a few
// modules are shared with the server, and nothing marks which. Derived rather
// than listed so a seventh is covered the day it is imported: loading one under
// plain Node is what fails if it grows a client-only import, directly or
// through a sibling.
const SERVER_SAFE_LIB = [
  ...new Set(
    ["server", "shared"].flatMap((dir) =>
      readdirSync(path.join(repoRoot, dir), { recursive: true, encoding: "utf8" })
        .map((f) => f.split(path.sep).join("/"))
        .filter((f) => f.endsWith(".ts"))
        .flatMap((f) => moduleEdges(`${dir}/${f}`, readFileSync(path.join(repoRoot, dir, f), "utf-8"), { types: true }))
        .filter((e) => e.local && /^lib\/([a-zA-Z]+\/)?[a-zA-Z]+$/.test(e.to))
        .map((e) => e.to.slice("lib/".length))
    )
  ),
].sort();

assert.ok(
  SERVER_SAFE_LIB.includes("game/gameEngine"),
  "the scan misses the server's import of lib/game/gameEngine.ts"
);

for (const name of SERVER_SAFE_LIB) {
  test(`lib/${name}.ts is loadable by plain Node — the server imports it`, async () => {
    const mod = await import(`../../lib/${name}.ts`);
    assert.ok(mod, `lib/${name}.ts failed to load`);
  });
}

// No database needed: this inspects how the Pool was constructed, not whether
// it can connect.
test("the Postgres pool is constructed with an error handler and timeouts", async () => {
  assert.throws(() => pool(), DatabaseNotOpenError);
  openDatabase();
  const appPool = pool();
  await (await closeDatabase()).ended;

  assert.equal(
    appPool.listenerCount("error"),
    1,
    "the pool must handle its own `error` event — an idle-client error with no listener is an unhandled EventEmitter error"
  );
  // pg defaults none of these, so an absent option reads as `undefined`.
  assert.deepEqual(
    {
      min: appPool.options.min,
      max: appPool.options.max,
      connectionTimeoutMillis: appPool.options.connectionTimeoutMillis,
      idleTimeoutMillis: appPool.options.idleTimeoutMillis,
      statement_timeout: appPool.options.statement_timeout,
      query_timeout: appPool.options.query_timeout,
    },
    {
      min: 2,
      max: 10,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      statement_timeout: 5_000,
      query_timeout: 5_000,
    },
    "every bound the pool is meant to carry must be set — an unset one is `undefined`, which waits forever"
  );
});
