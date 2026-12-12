// tests/ui-rules/pressDim.test.ts — pressDim is the one place a held control dims to Opacity.pressed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Opacity, pressDim } from "../../lib/tokens.ts";

test("dims after its base styles while held, and only then", () => {
  const base = { padding: 1 };
  assert.deepEqual(pressDim(base, false)({ pressed: true }), [base, false, { opacity: Opacity.pressed }]);
  assert.deepEqual(pressDim(base)({ pressed: false }), [base, false]);
});
