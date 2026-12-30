const path = require("path");

// Native release bundles keep Metro's default: no CI job runs one end to end.
const WEB_EXPORT = require("./scripts/metro/webExport").configureExport(process.argv, process.env, console.warn);

const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// @expo/vector-icons ships Ionicons whole — most of the font bytes the web
// downloaded — for the few dozen glyphs this app draws.
// scripts/fonts/build-icon-fonts.mjs writes the subsets; this is what makes the bundle
// use them. tests/tooling/iconSubset.test.ts fails if a new icon is used that the subsets
// were not built with.
const ICON_SUBSETS = {
  Ionicons: path.resolve(__dirname, "assets/fonts/Ionicons.subset.ttf"),
};
// On web, the names and code points of the same few dozen in place of the 30 KB map of all of them.
const IONICONS_MAP = path.join("glyphmaps", "Ionicons.json");
const IONICONS_MAP_SUBSET = path.resolve(__dirname, "scripts", "metro", "ionicons.glyphs.json");
config.resolver.assetExts.push("flac");

// zod re-exports every locale it has as `z.locales`, and Metro does not tree-shake, so all of them
// shipped (about 38 KB gzipped) for the English one zod registers by itself. Nothing reads
// `z.locales` (tests/tooling/zodLocales.test.ts).
const ZOD_ROOT = path.dirname(require.resolve("zod/package.json"));
const ZOD_LOCALES = path.join(ZOD_ROOT, "v4", "locales", "index.");
// `zod/v4/core`'s index re-exports a JSON-schema generator, a schema compiler and their helpers,
// about 180 KB of source that nothing here calls and Metro cannot shake out
// (tests/tooling/zodLocales.test.ts runs the client's schemas without them).
const ZOD_UNUSED = ["compile", "json-schema-processors", "to-json-schema", "json-schema-generator", "memoizer", "visit"].map(
  (name) => path.join(ZOD_ROOT, "v4", "core", `${name}.`)
);

// shared/zod.ts can only name the English locale as CommonJS, which loads a second, CommonJS copy of zod's
// core beside the ES module one the schemas use, about 6 KB gzipped.
const zodAsModule = (filePath) =>
  filePath.startsWith(ZOD_ROOT + path.sep) && filePath.endsWith(".cjs") ? filePath.replace(/\.cjs$/, ".js") : filePath;

// Reanimated runs its worklets-version check only under `__DEV__`, but imports it unconditionally, and
// its semver code cost a production first load about 9 KB gzipped. A release build gets a check that
// passes, so a caller that ever runs it there still gets an answer rather than a crash.
const WORKLETS_CHECK = path.join("react-native-reanimated", "scripts", "validate-worklets-version.js");
const WORKLETS_CHECK_PASSES = path.resolve(__dirname, "scripts", "metro", "workletsVersionOk.js");

// What a web bundle carries for nothing: Metro cannot shake expo-router's index, so its bottom tabs ship
// with no tab in the app (tests/tooling/webBundleStubs.test.ts), and Reanimated reaches react-native-web's
// style helpers through its CommonJS build, a second copy of what the app already loads.
const ROUTER_BUILD = path.join(path.dirname(require.resolve("expo-router/package.json")), "build");
const ROUTER_TABS = path.join(ROUTER_BUILD, "layouts", "Tabs.js");
// The router's own error screens read this one context from the tabs' index, and nothing else.
const BOTTOM_TABS = path.join(ROUTER_BUILD, "react-navigation", "bottom-tabs", "index.js");
const TAB_BAR_HEIGHT = path.join(ROUTER_BUILD, "react-navigation", "bottom-tabs", "utils", "BottomTabBarHeightContext.js");
const RNW_DIST = path.join(path.dirname(require.resolve("react-native-web/package.json")), "dist") + path.sep;
const RNW_COMMONJS = RNW_DIST + "cjs" + path.sep;
// The router asks for react-native as CommonJS, so all of react-native-web shipped, about 40 KB gzipped of it
// components nothing draws and a second animation library (tests/tooling/webBundleStubs.test.ts).
const RNW_UNUSED = [
  "Button", "CheckBox", "FlatList", "ImageBackground", "PanResponder", "Picker", "ProgressBar", "RefreshControl", "SectionList",
  "Switch", "Touchable", "TouchableHighlight", "TouchableNativeFeedback", "TouchableOpacity", "TouchableWithoutFeedback", "VirtualizedList",
];
const RNW_STAND_INS = new Map([
  [path.join(RNW_DIST, "exports", "Animated", "index.js"), path.resolve(__dirname, "scripts", "metro", "rnwStillAnimated.js")],
  ...RNW_UNUSED.map((name) => [path.join(RNW_DIST, "exports", name, "index.js"), path.resolve(__dirname, "scripts", "metro", "rnwLeftOut.js")]),
]);

// The router wraps the app in a provider for `<Head>`, which the app draws none of (tests/tooling/webBundleStubs.test.ts).
const ROUTER_HEAD = path.join(ROUTER_BUILD, "head", "index.js");
const ROUTER_HEAD_PROVIDER = path.resolve(__dirname, "scripts", "metro", "routerHead.js");

// Every language ships in the app and on the server; a web page downloads the one its player chose. Named here
// because Node needs the import's `.ts`, and Metro looks for no `.web.ts` behind one.
const CATALOGS = path.resolve(__dirname, "shared", "catalogs.ts");
const CATALOGS_ON_DEMAND = path.resolve(__dirname, "shared", "catalogs.web.ts");

// The same `.ts` trap: lib/i18n.ts names deviceLocale.ts for Node, and a web
// page reads its languages from the navigator rather than shipping
// expo-localization in the first load to be told them.
const DEVICE_LOCALE = path.resolve(__dirname, "lib", "device", "deviceLocale.ts");
const DEVICE_LOCALE_WEB = path.resolve(__dirname, "lib", "device", "deviceLocale.web.ts");

if (WEB_EXPORT) {
  // Metro's own parameter names are one letter's meaning in the modules it renames and another's in the rest: left
  // to the minifier, all read alike, and gzip packs both loads some 4% smaller.
  config.transformer.unstable_disableNormalizePseudoGlobals = true;
  config.transformer.minifierPath = require.resolve("./scripts/metro/minify");
  // Every browser the page serves reads ES2020, and the page says it is UTF-8; terser otherwise writes for ES5, and Metro has it escape every accent.
  const { minifierConfig } = config.transformer;
  config.transformer.minifierConfig = { ...minifierConfig, ecma: 2020, output: { ...minifierConfig.output, ascii_only: false }, compress: { ...minifierConfig.compress, passes: 3 } };
}

// Opened by a development or an e2e build alone (lib/captureRoute.ts), and in the table's file with all its states.
const CAPTURE_HARNESS = path.resolve(__dirname, "components", "CaptureHarness.tsx");
const E2E_BUILD = process.env.EXPO_PUBLIC_E2E_FAST === "1";

const defaultResolve = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const family = Object.keys(ICON_SUBSETS).find((f) => moduleName.endsWith(`/Fonts/${f}.ttf`));
  if (family) return { type: "sourceFile", filePath: ICON_SUBSETS[family] };
  const resolved = (defaultResolve ?? context.resolveRequest)(context, moduleName, platform);
  if (resolved.type !== "sourceFile") return resolved;
  if (resolved.filePath.startsWith(ZOD_LOCALES) || ZOD_UNUSED.some((f) => resolved.filePath.startsWith(f))) return { type: "empty" };
  if (platform === "web" && resolved.filePath === CATALOGS) return { type: "sourceFile", filePath: CATALOGS_ON_DEMAND };
  if (platform === "web" && resolved.filePath === DEVICE_LOCALE) return { type: "sourceFile", filePath: DEVICE_LOCALE_WEB };
  if (platform === "web" && resolved.filePath === ROUTER_TABS) return { type: "empty" };
  if (platform === "web" && resolved.filePath === BOTTOM_TABS) return { type: "sourceFile", filePath: TAB_BAR_HEIGHT };
  if (platform === "web" && resolved.filePath === ROUTER_HEAD) return { type: "sourceFile", filePath: ROUTER_HEAD_PROVIDER };
  if (platform === "web" && resolved.filePath.endsWith(path.sep + IONICONS_MAP)) return { type: "sourceFile", filePath: IONICONS_MAP_SUBSET };
  if (platform === "web" && resolved.filePath.startsWith(RNW_DIST)) {
    const module = resolved.filePath.startsWith(RNW_COMMONJS) ? RNW_DIST + resolved.filePath.slice(RNW_COMMONJS.length) : resolved.filePath;
    return { type: "sourceFile", filePath: RNW_STAND_INS.get(module) ?? module };
  }
  if (platform === "web" && !context.dev && !E2E_BUILD && resolved.filePath === CAPTURE_HARNESS) return { type: "empty" };
  if (!context.dev && resolved.filePath.endsWith(path.sep + WORKLETS_CHECK)) return { type: "sourceFile", filePath: WORKLETS_CHECK_PASSES };
  return { ...resolved, filePath: zodAsModule(resolved.filePath) };
};

// Metro's transform cache is machine-wide, and its key covers neither the project root nor
// the `EXPO_PUBLIC_*` values babel inlines into the code it caches. Both are inputs the
// transform genuinely depends on, so both belong in the key.
// See docs/agents/traps.md, "Remaining traps".
const inlinedEnv = Object.keys(process.env)
  .filter((k) => k.startsWith("EXPO_PUBLIC_"))
  .sort()
  .map((k) => `${k}=${process.env[k]}`)
  .join(",");

config.cacheVersion = `${config.cacheVersion}-${__dirname}-${inlinedEnv}`;

module.exports = config;
