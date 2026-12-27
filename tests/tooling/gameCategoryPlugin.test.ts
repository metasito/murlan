import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
type Manifest = { manifest: { application?: { $: Record<string, string> }[] } };
const { declareGame } = require("../../plugins/withGameCategory.js") as { declareGame: (manifest: Manifest) => Manifest };

test("the Android app is declared a game, which a tablet's landscape lock needs from Android 16 on", () => {
  const { plugins } = (require("../../app.json") as { expo: { plugins: unknown[] } }).expo;
  assert.ok(plugins.includes("./plugins/withGameCategory.js"), "app.json does not run the plugin");
  const { application } = declareGame({ manifest: { application: [{ $: { "android:name": ".MainApplication" } }] } }).manifest;
  assert.deepEqual(application, [{ $: { "android:name": ".MainApplication", "android:appCategory": "game" } }]);
});

test("a manifest without the app's own entry fails the prebuild instead of shipping without it", () => {
  assert.throws(() => declareGame({ manifest: {} }));
});
