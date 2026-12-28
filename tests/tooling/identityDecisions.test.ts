// tests/tooling/identityDecisions.test.ts — app.json holds ADR-0026's identity, landscape and tablet scope.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const expo = JSON.parse(readFileSync(path.join(root, "app.json"), "utf8")).expo;

test("the bundle and package are the identity ADR-0026 records", () => {
  assert.equal(expo.ios.bundleIdentifier, "com.metasito.murlan");
  assert.equal(expo.android.package, "com.metasito.murlan");
});

test("the native app is landscape only and iPhone only, as ADR-0026 records", () => {
  assert.equal(expo.orientation, "landscape");
  assert.equal(expo.ios.supportsTablet, false);
});

test("the record the config is pinned to is still there", () => {
  const adr = readFileSync(path.join(root, "docs/adr/0026-royale-identity-landscape-and-pacing.md"), "utf8");
  assert.match(adr, /com\.metasito\.murlan/);
  assert.match(adr, /\*\*Status:\*\* Accepted/);
});
