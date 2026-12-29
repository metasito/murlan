// tests/server/testOnlyEnvScan.test.ts — the source scans split out of testOnlyEnv.test.ts so the mutation run keeps that file's behaviour tests
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// Production tuning, not a test seam: these are meant to be set on a deployment.
const PRODUCTION_CONFIG = new Set([
  "MURLAN_PG_POOL_MAX",
  "MURLAN_ARGON2_MAX_WAITING",
  "MURLAN_MAX_SOCKETS",
  "MURLAN_MAX_UNAUTHENTICATED_SOCKETS_PER_IP",
  "MURLAN_SCHEMA_DDL_TIMEOUT_MS",
  // deploy/runtime.json's launch peak, range-checked at boot (server/store/clusterPeak.ts).
  "MURLAN_MAX_CLUSTER_MESSAGES_PER_SECOND",
]);

/**
 * Every `MURLAN_*` the given sources read straight from the environment,
 * however the name reaches the bracket: spelled out
 * (`process.env.MURLAN_X`, `process.env["MURLAN_X"]`, or a parameter
 * `env.MURLAN_X`) or through a const
 * (`const X_ENV = "MURLAN_X"; env[X_ENV]`, the const in any scanned file).
 * A name handed to `testOnlyEnv`/`timeoutFromEnv`/`envVar:` is not a bare
 * read and is not reported; neither is one only named in an error string.
 */
function envReadsIn(sources: [string, string][]): { file: string; name: string }[] {
  const constNames = new Map<string, string>();
  for (const [, source] of sources) {
    for (const m of source.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*"(MURLAN_\w+)"/g)) {
      constNames.set(m[1]!, m[2]!);
    }
  }
  return sources.flatMap(([file, source]) => [
    ...[...source.matchAll(/process\.env(?:\.|\[")(MURLAN_\w+)/g)].map((m) => ({ file, name: m[1]! })),
    // A parameter named `env` read directly; the lookbehind keeps the
    // `process.env.` reads above from being counted a second time.
    ...[...source.matchAll(/(?<!process\.)\benv\.(MURLAN_\w+)/g)].map((m) => ({ file, name: m[1]! })),
    ...[...source.matchAll(/\benv\[([A-Za-z_$][\w$]*)\]/g)]
      .map((m) => constNames.get(m[1]!))
      .filter((name): name is string => name !== undefined)
      .map((name) => ({ file, name })),
  ]);
}

function serverEnvReads(): { file: string; name: string }[] {
  const dir = path.join(repoRoot, "server");
  const sources = readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts"))
    .map((file): [string, string] => [file, readFileSync(path.join(dir, file), "utf8")]);
  return envReadsIn(sources);
}

test("every other MURLAN_* the server reads goes through testOnlyEnv", () => {
  const bare = serverEnvReads()
    .filter(({ name }) => !PRODUCTION_CONFIG.has(name))
    .map(({ file, name }) => `${file}: ${name}`);
  assert.deepEqual(bare, []);
});

test("every production-config exemption is still read by the server", () => {
  const read = new Set(serverEnvReads().map(({ name }) => name));
  assert.deepEqual([...PRODUCTION_CONFIG].filter((name) => !read.has(name)), []);
});

test("the scan sees a name that reaches the environment through a const, and not the sanctioned paths", () => {
  const planted: [string, string][] = [
    ["a.ts", 'export const PEAK_ENV = "MURLAN_PEAK";\nexport const peak = (env = process.env) => env[PEAK_ENV];'],
    ["b.ts", 'import { PEAK_ENV } from "./a.ts";\nexport const other = (env: Record<string, string>) => env[PEAK_ENV];'],
    ["c.ts", 'const direct = process.env.MURLAN_DIRECT;\nconst bracket = process.env["MURLAN_BRACKET"];'],
    ["d.ts", 'const seam = testOnlyEnv("MURLAN_SEAM");\nconst timer = timeoutFromEnv("MURLAN_TIMER", 1);\nconst limit = { envVar: "MURLAN_LIMIT" };\nconst named = "MURLAN_TIMER must be positive";'],
    // The passwordHash shape: a defaulted `env` parameter read by name.
    ["e.ts", 'export const gate = (env: Record<string, string | undefined> = process.env) => env.MURLAN_GATE === "1";'],
  ];
  assert.deepEqual(envReadsIn(planted), [
    { file: "a.ts", name: "MURLAN_PEAK" },
    { file: "b.ts", name: "MURLAN_PEAK" },
    { file: "c.ts", name: "MURLAN_DIRECT" },
    { file: "c.ts", name: "MURLAN_BRACKET" },
    { file: "e.ts", name: "MURLAN_GATE" },
  ]);
});
