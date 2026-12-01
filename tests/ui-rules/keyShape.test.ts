// One shape for a table key and a match-board button.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Radius } from "../../lib/tokens.ts";

test("a table key and a match-board button share one radius, between a card and a sheet", () => {
  assert.equal(Radius.key, 14);
  assert.ok(Radius.key > Radius.md && Radius.key < Radius.lg);
});
