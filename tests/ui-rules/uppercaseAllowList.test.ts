// Sentence case everywhere; capitals only on the table keys and the match-board buttons (owner).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { clientSources } from "../helpers/sourceScan.ts";
import { pendingProblems } from "../helpers/pendingList.ts";
import { Type } from "../../lib/tokens.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const UPPERCASE = /textTransform\s*:[^,}]*?["']uppercase["']|\.to(?:Locale)?UpperCase\(/g;

// Type.key is the table keys' and the match-board buttons' style.
const KEYS: Record<string, number> = {
  "lib/tokens.ts": 1,
  "components/table/actions.tsx": 1,
};

// Capitals that are not display: a code, a hex, a first letter of a sentence, a width measure.
const NOT_DISPLAY: Record<string, number> = {
  "app/(online)/index.tsx": 1, // the join code the player types
  "lib/deepLink.ts": 1, // the join code read from a link
  "lib/tokens.ts": 1, // a hex colour
  "components/table/floatModel.ts": 1, // capitalises a sentence's first letter
  "lib/relativeTime.ts": 1, // capitalises a sentence's first letter
  "components/table/noticeWidth.ts": 1, // measures the width the renderer's `upper` run draws
  "lib/game/initials.ts": 1, // a name's monogram: one letter written as a capital, not a word set in caps
};

// Delete an entry when its file stops shouting; the list never grows.
const PENDING: Record<string, number> = {
  "components/ErrorFallback.tsx": 1,
};

function allowed(): Record<string, number> {
  const out: Record<string, number> = { ...KEYS };
  for (const [file, n] of Object.entries(NOT_DISPLAY)) out[file] = (out[file] ?? 0) + n;
  return out;
}

function counts(sources: [string, string][]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [file, src] of sources) {
    const n = src.match(UPPERCASE)?.length ?? 0;
    if (n) out[file] = n;
  }
  return out;
}

test("uppercase appears only on the keys, the named non-display uses and the pending list", () => {
  const sources = clientSources(root);
  assert.ok(sources.length > 100, `only ${sources.length} files scanned`);
  assert.deepEqual(pendingProblems(counts(sources), allowed(), PENDING), []);
});

test("every disc drawing a player's letter asks lib/game/initials.ts for it", async () => {
  const { nameInitial } = await import("../../lib/game/initials.ts");
  assert.deepEqual(["ana", "  luan", "émile", "Besnik 2", ""].map(nameInitial), ["A", "L", "É", "B", ""]);
  const sources = new Map(clientSources(root));
  for (const file of ["components/Avatar.tsx", "components/table/seats.tsx", "components/table/TableNotice.tsx", "lib/game/scorePill.ts"]) {
    const src = sources.get(file);
    assert.ok(src, `${file} was not scanned`);
    assert.match(src, /\bnameInitial\(/, `${file} draws its own initial`);
  }
});

test("the section label is sentence case and the key is not", () => {
  assert.equal("textTransform" in Type.sectionLabel, false);
  assert.equal((Type.key as { textTransform?: string }).textTransform, "uppercase");
});

test("the scan reads a value on the next line and a case call", () => {
  assert.equal("{ textTransform:\n  'uppercase' }".match(UPPERCASE)?.length, 1);
  assert.equal("textTransform: x ? \"uppercase\" : \"none\"".match(UPPERCASE)?.length, 1);
  assert.equal("name.toUpperCase() + a.toLocaleUpperCase(l)".match(UPPERCASE)?.length, 2);
  assert.equal("{ textTransform: 'none', a: 'uppercase' }".match(UPPERCASE), null);
});

test("the list fails on a new offender, a changed count, a stale entry and a stale allowance", () => {
  const found = { "a.tsx": 1, "k.tsx": 2 };
  assert.deepEqual(pendingProblems(found, { "k.tsx": 2 }, { "a.tsx": 1 }), []);
  assert.equal(pendingProblems({ ...found, "b.tsx": 1 }, { "k.tsx": 2 }, { "a.tsx": 1 }).length, 1);
  assert.equal(pendingProblems({ ...found, "a.tsx": 2 }, { "k.tsx": 2 }, { "a.tsx": 1 }).length, 1);
  assert.equal(pendingProblems({ "k.tsx": 2 }, { "k.tsx": 2 }, { "a.tsx": 1 }).length, 1);
  assert.equal(pendingProblems({ "a.tsx": 1 }, { "k.tsx": 2 }, { "a.tsx": 1 }).length, 1);
  assert.equal(pendingProblems({ "a.tsx": 1, "k.tsx": 3 }, { "k.tsx": 2 }, { "a.tsx": 1 }).length, 1);
});
