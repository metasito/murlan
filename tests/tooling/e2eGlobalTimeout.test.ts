import { test } from "node:test";
import assert from "node:assert/strict";
import { localGlobalTimeoutMs } from "../../tools/suites/browser/e2eGlobalTimeout.mjs";

const DEFAULT = 23 * 60_000;
test("CI keeps its job timeout", () => assert.equal(localGlobalTimeoutMs({ CI: "true" }), undefined));
test("0 or garbage cannot switch it off", () => {
  for (const E2E_GLOBAL_TIMEOUT_MS of [undefined, "0", "-1", "soon"]) assert.equal(localGlobalTimeoutMs({ E2E_GLOBAL_TIMEOUT_MS }), DEFAULT);
});
test("an explicit limit is honoured", () => assert.equal(localGlobalTimeoutMs({ E2E_GLOBAL_TIMEOUT_MS: "60000" }), 60_000));
