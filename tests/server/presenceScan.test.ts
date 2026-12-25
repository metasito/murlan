// tests/server/presenceScan.test.ts — presence is state in Redis, asked by key: nothing under
// server/ sweeps the cluster's sockets for it. The behaviour this stands beside:
// tests/integration/presenceCluster.test.ts (no FETCH_SOCKETS per connect).
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { blankComments, scanSources, sourcesUnder } from "../helpers/sourceScan.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

const fetches = (sources: [string, string][]) =>
  scanSources(/\bfetchSockets\s*\(/g, sources.map(([f, src]): [string, string] => [f, blankComments(src)]));

test("nothing under server/ asks the cluster for its sockets", () => {
  const sources = sourcesUnder(repoRoot, ["server"], /\.[cm]?[jt]sx?$/);
  assert.ok(sources.some(([f]) => f === "server/socket/socketRegistry.ts"), "the scan read no server source");
  assert.deepEqual(fetches(sources), []);
});

test("the scan sees what it forbids, and not a comment", () => {
  const planted: [string, string][] = [
    ["a.ts", "await io.in(room).fetchSockets();"],
    ["b.ts", "await io\n  .fetchSockets ();"],
    ["c.ts", "// io.fetchSockets()\nawait client.get(k);"],
  ];
  assert.deepEqual([...new Set(fetches(planted).map((s) => s.split(":")[0]))], ["a.ts", "b.ts"]);
});
