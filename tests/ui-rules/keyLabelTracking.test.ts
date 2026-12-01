import { test } from "node:test";
import assert from "node:assert/strict";
import { keyLabelTracking } from "../../components/cardFaceModel.ts";
import { TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";

const BASE = 1.96;

test("a key label keeps its tracking below the font-scale cap", () => {
  assert.equal(keyLabelTracking(BASE, 1), BASE);
  assert.equal(keyLabelTracking(BASE, TABLE_FONT_SCALE_MAX - 0.01), BASE);
});

test("a key label tightens its tracking at the cap, and no further past it", () => {
  const atCap = keyLabelTracking(BASE, TABLE_FONT_SCALE_MAX);
  assert.ok(atCap < BASE);
  assert.ok(atCap > 0);
  assert.equal(keyLabelTracking(BASE, 3.1), atCap);
});
