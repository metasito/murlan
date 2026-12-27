// tests/tooling/hostGuard.test.ts — a harness that registers accounts and
// plays tables cannot be aimed at production, and cannot drift onto a
// public host nobody typed back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hostGuardError, isLocalHostname, isProdHostname } from "../soak/hostGuard.ts";

test("production names are recognised, lookalikes are not", () => {
  for (const host of [
    "prod.example.com",
    "production.example.com",
    "api-prod.example.com",
    "example-production.eu",
    "live.example.com",
    "prd.example.com",
    "prod",
  ]) {
    assert.equal(isProdHostname(host), true, host);
  }
  for (const host of ["murlan.live", "olive.example.com", "staging.example.com", "product.example.com", "127.0.0.1"]) {
    assert.equal(isProdHostname(host), false, host);
  }
});

test("loopback, private and disposable names need no confirmation", () => {
  for (const host of [
    "localhost",
    "127.0.0.1",
    "10.0.0.5",
    "172.16.3.4",
    "192.168.1.9",
    "::1",
    "baseline",
    "head.internal",
    "pair.test",
    "box.local",
  ]) {
    assert.equal(isLocalHostname(host), true, host);
    assert.equal(hostGuardError(host, new Set()), null, host);
  }
});

test("a public host must be typed back; production is refused even then", () => {
  assert.match(hostGuardError("staging.example.com", new Set())!, /--confirm-host staging\.example\.com/);
  assert.equal(hostGuardError("staging.example.com", new Set(["staging.example.com"])), null);
  assert.match(
    hostGuardError("prod.example.com", new Set(["prod.example.com"]))!,
    /refuses production outright/
  );
  assert.match(
    hostGuardError("staging.example.com", new Set(), "target", "--staging-confirm")!,
    /--staging-confirm staging\.example\.com/
  );
});
