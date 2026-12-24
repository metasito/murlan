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

test("the match-board buttons are the shared key and the shared slab, with no corner of their own", () => {
  for (const part of [/<KeyFace\b/g, /<Slab\b/g]) assert.ok(count("components/table/matchBoard.tsx", part) >= 1, String(part));
  assert.equal(count("components/table/matchBoard.tsx", /\bRadius\.(?:key|sm|md|lg|xl|full)\b/g), 0);
});
