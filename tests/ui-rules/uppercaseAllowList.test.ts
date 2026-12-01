// Sentence case everywhere; capitals only on the table keys and the match-board buttons (owner).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { clientSources } from "../helpers/sourceScan.ts";
import { pendingProblems } from "../helpers/pendingList.ts";
import { Type } from "../../lib/tokens.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const UPPERCASE = /textTransform[^\n]*["']uppercase["']/g;

// Type.key is the table keys' and the match-board buttons' style; TableNotice renders a notice
// run's `upper`, which the key and initial roles set.
const ALLOWED = ["lib/tokens.ts", "components/table/actions.tsx", "components/table/TableNotice.tsx"];

// Delete an entry when its file stops shouting; the list never grows.
const PENDING: Record<string, number> = {
  "components/ErrorFallback.tsx": 1,
  "components/table/matchBoard.tsx": 1,
  "components/table/scorePill.tsx": 4,
  "components/table/seats.tsx": 1,
};

function counts(sources: [string, string][]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [file, src] of sources) {
    const n = src.match(UPPERCASE)?.length ?? 0;
    if (n) out[file] = n;
  }
  return out;
}

test("uppercase appears only in the allow-list, and the pending list names exactly what is left", () => {
  const sources = clientSources(root);
  assert.ok(sources.length > 100, `only ${sources.length} files scanned`);
  const found = counts(sources);
  assert.equal(found["lib/tokens.ts"], 1, "lib/tokens.ts may uppercase Type.key alone");
  assert.deepEqual(pendingProblems(found, ALLOWED, PENDING), []);
});

test("the section label is sentence case and the key is not", () => {
  assert.equal("textTransform" in Type.sectionLabel, false);
  assert.equal((Type.key as { textTransform?: string }).textTransform, "uppercase");
});

test("the list fails on a new offender, a changed count, a stale entry and a stale allowance", () => {
  const found = { "a.tsx": 1, "k.tsx": 2 };
  assert.deepEqual(pendingProblems(found, ["k.tsx"], { "a.tsx": 1 }), []);
  assert.equal(pendingProblems({ ...found, "b.tsx": 1 }, ["k.tsx"], { "a.tsx": 1 }).length, 1);
  assert.equal(pendingProblems({ ...found, "a.tsx": 2 }, ["k.tsx"], { "a.tsx": 1 }).length, 1);
  assert.equal(pendingProblems({ "k.tsx": 2 }, ["k.tsx"], { "a.tsx": 1 }).length, 1);
  assert.equal(pendingProblems({ "a.tsx": 1 }, ["k.tsx"], { "a.tsx": 1 }).length, 1);
});
