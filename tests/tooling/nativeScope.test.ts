import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { needsNative, patchReader } from "../../tools/ci/nativeScope.mjs";
import { TABLE } from "../../tools/ci/scopeOf.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const pkg = (dependencies: object, devDependencies: object = {}) => JSON.stringify({ dependencies, devDependencies });
const base = pkg({ expo: "54.0.1", "react-native-svg": "15.1.0" }, { jest: "29.0.0" });

test("a library added, removed or re-versioned needs them", () => {
  assert.equal(needsNative(["package.json"], base, pkg({ expo: "54.0.2", "react-native-svg": "15.1.0" })), true);
  assert.equal(needsNative(["package.json"], base, pkg({ expo: "54.0.1" })), true);
  assert.equal(needsNative(["package.json"], base, pkg({ expo: "54.0.1", "react-native-svg": "15.1.0", x: "1" })), true);
});

test("a devDependency, a script or anything else does not", () => {
  assert.equal(needsNative(["package.json"], base, pkg({ expo: "54.0.1", "react-native-svg": "15.1.0" }, { jest: "30.0.0" })), false);
  assert.equal(needsNative(["components/Card.tsx", "package-lock.json", "README.md"], "", ""), false);
});

test("what package.json tells the native builds beyond its dependencies needs them, whatever its key order", () => {
  const with_ = (keys: object) => JSON.stringify({ ...JSON.parse(base), ...keys });
  const flags = (on: boolean) => ({ reanimated: { staticFeatureFlags: { A: on, B: true } } });
  const list = (...buildFromSource: string[]) => ({ expo: { autolinking: { ios: { buildFromSource } } } });
  for (const [before, after] of [[flags(true), flags(false)], [{}, flags(true)], [list("a", "b"), list("a")], [list("a"), {}], [{}, { worklets: { staticFeatureFlags: { A: true } } }]])
    assert.equal(needsNative(["package.json"], with_(before), with_(after)), true, JSON.stringify([before, after]));
  assert.equal(needsNative(["package.json"], with_(flags(true)), with_({ reanimated: { staticFeatureFlags: { B: true, A: true } } })), false);
});

test("the check of what EAS links prebuilt runs when it is edited, in the job that runs it", () => {
  assert.equal(needsNative(["tools/ci/easPods.rb"], "", ""), true);
  assert.equal(needsNative(["tools/ci/pick-simulator.mjs"], "", ""), false);
});

test("the Firebase config, which the Android project is generated from, compiles", () => {
  assert.equal(needsNative(["google-services.json"], "", ""), true);
});

test("an unreadable package.json runs them", () => {
  assert.equal(needsNative(["package.json"], "", base), true);
});

const AUDIO = "patches/react-native-audio-api+0.13.6.patch";
const ADAPTER = "patches/@stryker-mutator+tap-runner+10.2.0.patch";
const repoPatch = (f: string) => readFileSync(path.join(repoRoot, f), "utf8");

test("a patch counts as native by the paths its own diff touches", () => {
  assert.equal(needsNative([AUDIO], "", "", repoPatch), true);
  assert.equal(needsNative([ADAPTER], "", "", repoPatch), false);
});

test("a native hunk planted in a JS-only patch flips the answer", () => {
  const planted = `${repoPatch(ADAPTER)}diff --git a/node_modules/x/android/src/X.kt b/node_modules/x/android/src/X.kt\n`;
  assert.equal(needsNative([ADAPTER], "", "", () => planted), true);
});

test("a patch whose text cannot be read runs the compiles", () => {
  assert.equal(needsNative([AUDIO], "", "", () => null), true);
});

const header = (p: string) => `diff --git ${p.replace(/^("?)/, "$1a/")} ${p.replace(/^("?)/, "$1b/")}\n+x\n`;

test("quoted and CRLF headers are parsed, not left to the fail-safe", () => {
  assert.equal(needsNative([ADAPTER], "", "", () => header('"node_modules/x/ios/\\303\\251.mm"')), true);
  assert.equal(needsNative([ADAPTER], "", "", () => header('"node_modules/x/dist/\\303\\251.js"')), false);
  assert.equal(needsNative([ADAPTER], "", "", () => header("node_modules/x/dist/my file.js")), false);
  assert.equal(needsNative([AUDIO], "", "", () => repoPatch(AUDIO).replace(/\n/g, "\r\n")), true);
  assert.equal(needsNative([ADAPTER], "", "", () => repoPatch(ADAPTER).replace(/\n/g, "\r\n")), false);
});

test("readable text with no diff header runs the compiles", () => {
  for (const text of ["", "--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-a\n+b\n"]) {
    assert.equal(needsNative([ADAPTER], "", "", () => text), true, JSON.stringify(text));
  }
});

test("a native source outside a native folder is native", () => {
  for (const f of ["src/Foo.swift", "src/foo.hpp", "src/foo.c", "build.gradle"]) {
    assert.equal(needsNative([ADAPTER], "", "", () => header(`node_modules/x/${f}`)), true, f);
  }
});

test("the CLI reads a patch at HEAD, else at the base, else not at all", () => {
  const show = (have: Record<string, string>) => (rev: string, f: string) => {
    if (!(`${rev}:${f}` in have)) throw new Error("missing");
    return have[`${rev}:${f}`];
  };
  assert.equal(patchReader(show({ "HEAD:p": "new", "main:p": "old" }), "main")("p"), "new");
  assert.equal(patchReader(show({ "main:p": "old" }), "main")("p"), "old");
  assert.equal(patchReader(show({}), "main")("p"), null);
});

const NATIVE_SAMPLES = [
  "app.json",
  "app.config.js",
  "app.config.ts",
  "eas.json",
  "google-services.json",
  "modules/murlan-diagnostics/ios/MurlanDiagnosticsModule.swift",
  "modules/murlan-diagnostics/android/build.gradle",
  "modules/murlan-diagnostics/index.ts",
  "plugins/withReactNativeFromSource.js",
  "patches/react-native-audio-api+0.13.6.patch",
  ".github/actions/ios-app/action.yml",
  "assets/fonts/SpecialGothic_Title.ttf",
  "package.json",
];

/** native.yml's own steps, which the sideloaded app's build does not run. */
const ITS_OWN = [".github/workflows/native.yml", "tools/ci/easPods.rb"];

test("every row that compiles has a sample here", () => {
  const sampled = (pattern: string) => NATIVE_SAMPLES.some((f) => path.posix.matchesGlob(f, pattern.endsWith("/") ? `${pattern}**` : pattern));
  const compiles = TABLE.filter(([, jobs]) => jobs.split(" ").includes("compile")).map(([pattern]) => pattern);
  assert.ok(compiles.length >= 8, `only ${compiles.length} rows compile`);
  assert.deepEqual(compiles.filter((p) => !ITS_OWN.includes(p) && !sampled(p)), []);
  for (const f of [...NATIVE_SAMPLES, ...ITS_OWN]) assert.equal(needsNative([f], "", "", () => null), true, f);
});

test("ios-device.yml builds on a push touching any native class", () => {
  const workflow = readFileSync(path.join(repoRoot, ".github/workflows/ios-device.yml"), "utf8");
  const block = /\n {4}paths:\n((?: {6}- .+\n)+)/.exec(workflow);
  assert.ok(block, "ios-device.yml has no push paths");
  const globs = [...block[1].matchAll(/- (.+)/g)].map((m) => m[1].trim());
  const missed = NATIVE_SAMPLES.filter((f) => !globs.some((g) => path.posix.matchesGlob(f, g)));
  assert.deepEqual(missed, [], "a change to only these never rebuilds the sideload .ipa");
});
