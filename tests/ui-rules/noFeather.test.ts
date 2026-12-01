// One icon family: Ionicons. Feather is ported out file by file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { clientSources } from "../helpers/sourceScan.ts";
import { pendingProblems } from "../helpers/pendingList.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FEATHER_NAMED = /import\s*\{[^}]*\bFeather\b[^}]*\}\s*from\s+["']@expo\/vector-icons["']|@expo\/vector-icons\/Feather/g;

// Delete an entry when its file is ported; the list never grows.
const PENDING: Record<string, number> = {
  "components/ErrorFallback.tsx": 1,
  "components/SessionReplacedNotice.tsx": 1,
  "components/SettingsModal.tsx": 1,
  "components/table/settingsSheet.tsx": 1,
};

test("Feather is imported only by the files still to be ported", () => {
  const sources = clientSources(root);
  assert.ok(sources.length > 100, `only ${sources.length} files scanned`);
  assert.ok(sources.some(([, src]) => src.includes("@expo/vector-icons/Ionicons")), "no Ionicons import found: the scan is not looking");
  const counts: Record<string, number> = {};
  for (const [file, src] of sources) {
    const n = src.match(FEATHER_NAMED)?.length ?? 0;
    if (n) counts[file] = n;
  }
  assert.deepEqual(pendingProblems(counts, {}, PENDING), []);
});

test("the Feather pattern reads both import shapes", () => {
  assert.equal('import Feather from "@expo/vector-icons/Feather";'.match(FEATHER_NAMED)?.length, 1);
  assert.equal('import { Feather, Ionicons } from "@expo/vector-icons";'.match(FEATHER_NAMED)?.length, 1);
  assert.equal('import { Ionicons } from "@expo/vector-icons";'.match(FEATHER_NAMED), null);
});
