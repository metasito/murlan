// metro.config.js leaves expo-router's bottom tabs and head, react-native-web's CommonJS copy and its components
// nothing draws out of the web bundle. That holds only while the app draws none and the files it answers with say the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { scanSources, sourcesUnder } from "../helpers/sourceScan.ts";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const require = createRequire(import.meta.url);
const { resolver } = require(path.join(repoRoot, "metro.config.js"));
const at = (filePath: string, platform = "web") =>
  resolver.resolveRequest({ resolveRequest: () => ({ type: "sourceFile", filePath }) }, "x", platform);

const ROUTER = path.join(path.dirname(require.resolve("expo-router/package.json")), "build");
const RNW = path.join(path.dirname(require.resolve("react-native-web/package.json")), "dist");
const TABS = path.join(ROUTER, "layouts", "Tabs.js");
const TABS_INDEX = path.join(ROUTER, "react-navigation", "bottom-tabs", "index.js");

const HEAD = path.join(ROUTER, "head", "index.js");
const LISTS = ["FlatList", "SectionList", "VirtualizedList"].map((name) => path.join(RNW, "exports", name, "index.js"));

const filesUnder = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".js"))
    .map((file) => path.join(dir, file));

test("the app draws no tabs", () => {
  const TABS_USED = /import\s[^;]*\bTabs\b[^;]*from "expo-router(?:\/[\w-]+)?"|<Tabs\b|from "expo-router\/(?:js-tabs|tabs)"/g;
  assert.equal(scanSources(TABS_USED, [["x.tsx", 'import { Stack, Tabs } from "expo-router";']]).length, 1);
  const sources = sourcesUnder(repoRoot, ["app", "components", "context", "lib"]);
  assert.ok(scanSources(/from "expo-router"/g, sources).length >= 10, "the scan found no expo-router import at all");
  assert.deepEqual(scanSources(TABS_USED, sources), []);
});

test("on web the tabs are empty, and their index is the one context the rest of the router reads from it", () => {
  assert.ok(existsSync(TABS) && existsSync(TABS_INDEX), "expo-router moved the files metro.config.js names");
  assert.deepEqual(at(TABS), { type: "empty" });
  const instead = at(TABS_INDEX).filePath;
  const read = new Set<string>();
  for (const file of filesUnder(ROUTER)) {
    const inTabs = file.startsWith(path.dirname(TABS_INDEX) + path.sep) || file.startsWith(path.join(ROUTER, "layouts", "Tabs"));
    if (inTabs) continue;
    const source = readFileSync(file, "utf8");
    if (!source.includes('/bottom-tabs")')) continue;
    const names = [...source.matchAll(/\b_bottomtabs\w*\.(\w+)/g)].map(([, name]) => name);
    assert.ok(names.length > 0, `${file} takes the tabs' index in a way this test cannot read`);
    for (const name of names) read.add(name);
  }
  assert.ok(read.size > 0, "nothing in the router reads the tabs' index: the answer for it can go");
  const offered = readFileSync(instead, "utf8");
  assert.deepEqual([...read].filter((name) => !offered.includes(`exports, "${name}"`)), []);
});

test("the app draws no list and no head", () => {
  const LEFT_OUT = /\b(?:FlatList|SectionList|VirtualizedList)\b|from "expo-router\/head"/g;
  assert.equal(scanSources(LEFT_OUT, [["x.tsx", '<Animated.FlatList />; import Head from "expo-router/head";']]).length, 2);
  assert.deepEqual(scanSources(LEFT_OUT, sourcesUnder(repoRoot, ["app", "components", "context", "lib"])), []);
});

test("on web a list is a component that says why it cannot be drawn", () => {
  for (const file of LISTS) {
    assert.ok(existsSync(file), `react-native-web moved ${file}`);
    const { default: NoList } = require(at(file).filePath);
    assert.throws(() => NoList(), /metro\.config\.js/);
    // The gesture handler asks this of every view it is handed.
    assert.equal({} instanceof NoList, false);
  }
});

test("on web the router's head is the provider around the app, which is all the router reads of it", () => {
  assert.ok(existsSync(HEAD), "expo-router moved the file metro.config.js names");
  const read = filesUnder(ROUTER)
    .filter((file) => !file.startsWith(path.dirname(HEAD) + path.sep))
    .map((file) => readFileSync(file, "utf8"))
    .flatMap((source) => [...source.matchAll(/\b_head\.([\w.]+)/g)].map(([, name]) => name));
  assert.deepEqual([...new Set(read)], ["Head.Provider"]);
  const { Head, default: imported } = require(at(HEAD).filePath);
  assert.equal(imported, Head);
  assert.equal(Head.Provider({ children: "app" }), "app");
  assert.throws(() => Head(), /metro\.config\.js/);
});

test("on web every react-native-web CommonJS file is its ES module twin, with the same names", () => {
  const webUtils = path.join(
    path.dirname(require.resolve("react-native-reanimated/package.json")),
    "lib/module/ReanimatedModule/js-reanimated/webUtils.js"
  );
  const named = [...readFileSync(webUtils, "utf8").matchAll(/from '(react-native-web\/dist\/cjs\/[^']+)'/g)].map(([, m]) => m);
  assert.ok(named.length >= 2, "Reanimated no longer names the CommonJS build");
  const twinless = filesUnder(path.join(RNW, "cjs")).filter((file) => !existsSync(at(file).filePath));
  assert.deepEqual(twinless, []);
  for (const specifier of named) {
    const twin = at(path.join(path.dirname(RNW), "..", specifier)).filePath;
    assert.ok(!twin.includes(`${path.sep}cjs${path.sep}`), twin);
    assert.match(readFileSync(twin, "utf8"), /export default/);
  }
  const preprocess = readFileSync(path.join(RNW, "exports/StyleSheet/preprocess.js"), "utf8");
  for (const name of ["createTransformValue", "createTextShadowValue"]) assert.match(preprocess, new RegExp(`export var ${name}\\b`));
});

/** The react-native components metro.config.js answers with the one that throws. */
const LEFT_OUT = readdirSync(path.join(RNW, "exports")).filter((name) =>
  path.basename(at(path.join(RNW, "exports", name, "index.js")).filePath ?? "") === "rnwLeftOut.js"
);
const ANIMATED = path.join(RNW, "exports", "Animated", "index.js");

test("the app draws none of the react-native components left out of the web bundle, nor its Animated", () => {
  assert.ok(LEFT_OUT.length >= 10, `only ${LEFT_OUT.length} are left out: react-native-web moved the files metro.config.js names`);
  const names = [...LEFT_OUT, "Animated"].join("|");
  const USED = new RegExp(`import\\s[^;]*\\b(?:${names})\\b[^;]*from "react-native"|<(?:Ionicons|Icon)\\.Button\\b`, "g");
  assert.equal(scanSources(USED, [["x.tsx", 'import { FlatList, View } from "react-native";']]).length, 1);
  const sources = sourcesUnder(repoRoot, ["app", "components", "context", "lib"]);
  assert.ok(scanSources(/from "react-native"/g, sources).length >= 50, "the scan found nothing taken from react-native");
  assert.deepEqual(scanSources(USED, sources), []);
});

test("the stand-in for Animated has every piece the libraries on the page read from it", () => {
  assert.ok(existsSync(ANIMATED), "react-native-web moved its Animated");
  const offered = readFileSync(at(ANIMATED).filePath, "utf8");
  const read = new Set<string>();
  for (const file of [
    path.join(ROUTER, "react-navigation/native-stack/views/NativeStackView.js"),
    path.join(ROUTER, "react-navigation/elements/Background.js"),
    path.join(ROUTER, "react-navigation/elements/PlatformPressable.js"),
    path.join(ROUTER, "views/Toast.js"),
    require.resolve("react-native-screens/lib/module/components/Screen.web.js"),
    require.resolve("react-native-gesture-handler/lib/module/v3/detectors/common.js"),
  ]) {
    const names = [...readFileSync(file, "utf8").matchAll(/\bAnimated\.(\w+)/g)].map(([, name]) => name);
    assert.ok(names.length > 0, `${file} no longer reads Animated: take it off this list`);
    for (const name of names) read.add(name);
  }
  assert.deepEqual([...read].filter((name) => !new RegExp(`\\b${name}\\b`).test(offered.split("export default")[1] ?? "")), []);
});

test("a player's web page leaves the capture harness out, and a phone keeps it", () => {
  const harness = path.join(repoRoot, "components", "CaptureHarness.tsx");
  assert.ok(existsSync(harness), "the harness moved from where metro.config.js names it");
  assert.deepEqual(at(harness), { type: "empty" });
  assert.equal(at(harness, "ios").filePath, harness);
});

test("the minifier never gives two things one name", () => {
  const { nthName } = require(path.join(repoRoot, "scripts", "metro", "minify.js"));
  const names = Array.from({ length: 20_000 }, (_, n) => nthName(n) as string);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(names.filter((name) => !/^[a-zA-Z$_][\w$]*$/.test(name)), []);
});

test("a module minified before is answered as it was, and one that differs in anything is minified anew", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "murlan-minify-"));
  const ask = (code: string, compress = true) => `await minify({ code: ${JSON.stringify(code)}, filename: "a.js", reserved: [], config: { compress: ${compress}, mangle: {} } })`;
  const sums = [ask("x(1 + 2);"), ask("x(1 + 2);"), ask("x(1 + 3);"), ask("x(1 + 2);", false)];
  const script = `const minify = require("./scripts/metro/minify.js"); (async () => console.log(JSON.stringify([${sums.join()}].map((r) => r.code))))()`;
  try {
    // Its directory is the system's temporary one, which a process reads from its own environment.
    const env = { ...process.env, TMPDIR: dir, TEMP: dir, TMP: dir };
    for (const when of ["first", "again"])
      assert.deepEqual(JSON.parse(execFileSync(process.execPath, ["-e", script], { cwd: repoRoot, env, encoding: "utf8" })), ["x(3);", "x(3);", "x(4);", "x(1+2);"], when);
    assert.equal(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a worklet's shortened hash is there, and tells it from every other in its module", () => {
  const { shortHashes } = require(path.join(repoRoot, "scripts", "metro", "minify.js"));
  const [a, sameDigits] = [12_345_678_901_234, 12_345_678_901_234 + 9_000];
  const out = shortHashes(`f.__workletHash = ${a};g.__workletHash = ${sameDigits};h.__workletHash=${a};x = ${a};`) as string;
  const [f, g, h] = [...out.matchAll(/__workletHash\s*=\s*(\d+)/g)].map((m) => Number(m[1]));
  assert.ok(f && g && f < 100_000 && f !== g && f === h, out);
  assert.ok(out.endsWith(`x = ${a};`), out);
});

test("native keeps the packages as they ship", () => {
  for (const file of [TABS, TABS_INDEX, HEAD, ANIMATED, ...LISTS, path.join(RNW, "cjs", "index.js")]) {
    for (const platform of ["ios", "android"]) assert.equal(at(file, platform).filePath, file);
  }
});
