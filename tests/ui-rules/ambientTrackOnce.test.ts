// tests/ui-rules/ambientTrackOnce.test.ts — the drift check of an ambient track is one hook's.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { componentSources } from "../helpers/sourceScan.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const HOOK = "components/table/useAmbientTrack.ts";

/** The files whose source runs a `setInterval` at `DRIFT_CHECK_MS`. */
function driftIntervals(sources: [string, string][]): string[] {
  return sources.filter(([, src]) => /setInterval\([\s\S]*?DRIFT_CHECK_MS\s*\)/.test(src)).map(([file]) => file);
}

test("the drift interval is started in the one hook, and nowhere else", () => {
  assert.deepEqual(driftIntervals(componentSources(root)), [HOOK]);
});

test("the scan sees a second copy (planted)", () => {
  const planted: [string, string][] = [[HOOK, "setInterval(() => 1, DRIFT_CHECK_MS);"], ["components/table/other.tsx", "const c = setInterval(() => {\n}, DRIFT_CHECK_MS);"]];
  assert.deepEqual(driftIntervals(planted), [HOOK, "components/table/other.tsx"]);
});

test("EndB calls the hook", () => {
  assert.match(readFileSync(path.join(root, "components/table/feltEndB.tsx"), "utf8"), /useAmbientTrack\(/);
});
