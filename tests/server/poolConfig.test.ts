// tests/server/poolConfig.test.ts — the one env knob on the connection pool.
//
// `MURLAN_PG_POOL_MAX` is set per environment: 10 deployed, a small number per
// process for the integration suites (tests/helpers/testServer.ts). A value pg
// cannot use has to be refused where it is read, because `new Pool({ max: NaN })`
// surfaces much later as a connection failure with nothing pointing back here.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { resolvePoolMax } from "../../server/store/db.ts";

describe("resolvePoolMax", () => {
  test("unset, or empty, is the deployed default", () => {
    assert.equal(resolvePoolMax(undefined), 10);
    assert.equal(resolvePoolMax(""), 10);
    assert.equal(resolvePoolMax("   "), 10);
  });

  test("an integer of at least two is taken as given", () => {
    assert.equal(resolvePoolMax("4"), 4);
    assert.equal(resolvePoolMax("2"), 2);
  });

  test("anything pg cannot use is refused, not passed through", () => {
    // "1" included: the retention sweep holds one app-pool client for its
    // leader lock while its deletes query the same pool, so a pool of one
    // starves every rule into its connection timeout.
    for (const raw of ["many", "4.5", "0", "1", "-2", "1e3x", "NaN"]) {
      assert.throws(
        () => resolvePoolMax(raw),
        /MURLAN_PG_POOL_MAX/,
        `${JSON.stringify(raw)} must not reach the pool`
      );
    }
  });
});
