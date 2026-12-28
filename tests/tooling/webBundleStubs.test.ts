// metro.config.js leaves expo-router's bottom tabs and head, and react-native-web's lists and CommonJS copy,
// out of the web bundle. That holds only while the app draws none of them and the files it answers with say the same.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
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
    const NoList = require(at(file).filePath);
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
    .filter((source) => /require\("[^"]*\/head(?:\/[^"]*)?"\)/.test(source))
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

test("native keeps the packages as they ship", () => {
  for (const file of [TABS, TABS_INDEX, HEAD, ...LISTS, path.join(RNW, "cjs", "index.js")]) {
    for (const platform of ["ios", "android"]) assert.equal(at(file, platform).filePath, file);
  }
});
