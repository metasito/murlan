// tests/tooling/identityDecisions.test.ts — app.json holds ADR-0026's identity and landscape, and ADR-0034's tablet scope.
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

test("the native app is landscape only on iPhone and iPad, as ADR-0026 and ADR-0034 record", () => {
  assert.equal(expo.orientation, "landscape");
  assert.equal(expo.ios.supportsTablet, true);
  assert.equal(expo.ios.requireFullScreen, true, "without it an iPad held upright stops the table at the turn-your-device prompt");
  assert.equal(expo.ios.infoPlist.UIStatusBarHidden, true, "an iPad mini draws its clock over the table's menu and score");
  assert.equal(expo.ios.infoPlist.UIViewControllerBasedStatusBarAppearance, false, "a view controller's own answer would show it again");
});

test("the record the config is pinned to is still there", () => {
  const adr = readFileSync(path.join(root, "docs/adr/0026-royale-identity-landscape-and-pacing.md"), "utf8");
  assert.match(adr, /com\.metasito\.murlan/);
  assert.match(adr, /\*\*Status:\*\* Accepted/);
});
