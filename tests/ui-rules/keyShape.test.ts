// One shape for a table key and a match-board button.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { clientSources } from "../helpers/sourceScan.ts";
import { Radius } from "../../lib/tokens.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const sources = clientSources(root);
const count = (file: string, pattern: RegExp) => sources.find(([f]) => f === file)?.[1].match(pattern)?.length ?? 0;

test("a table key and a match-board button share one radius, between a card and a sheet", () => {
  assert.equal(Radius.key, 14);
  assert.ok(Radius.key > Radius.md && Radius.key < Radius.lg);
});

test("the table keys read Radius.key, not a literal", () => {
  assert.ok(sources.length > 100, `only ${sources.length} files scanned`);
  assert.ok(count("components/table/actions.tsx", /\bRadius\.key\b/g) >= 1);
  assert.equal(count("components/table/actions.tsx", /=\s*14\b/g), 0);
});

test("the match-board buttons read Radius.key, the face and the seat under it both", () => {
  assert.ok(count("components/table/matchBoard.tsx", /\bRadius\.key\b/g) >= 2);
  assert.equal(count("components/table/matchBoard.tsx", /\bRadius\.(?:sm|md|lg|xl|full)\b/g), 0);
});
