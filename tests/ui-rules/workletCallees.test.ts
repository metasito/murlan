// tests/ui-rules/workletCallees.test.ts — a worklet calls only worklets.
//
// On the UI runtime a synchronous call to a plain JS function throws, and in a release build that ends
// the app. Web and Jest run worklets on the JS thread, so no other check sees it: only the device does.
// The worklets are the ones the build's own plugin makes, callbacks with no directive included, and
// each function one calls by name is followed to its definition, through imports. Not followed:
// a method call (`rig.resume()`), and a function handed to something that calls it (`ids.map(byTestId)`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { NodePath, types } from "@babel/core";
import { sourcesUnder } from "../helpers/sourceScan.ts";
import { localPath } from "../helpers/specifiers.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const here = createRequire(path.join(repoRoot, "package.json"));
const { transformSync, traverse } = here("@babel/core") as typeof import("@babel/core");
const PLUGIN = here.resolve("react-native-worklets/plugin");

/** The plugin makes a worklet of a function with the directive, and of callbacks given to these packages' functions. */
const UI_CODE = /worklet|react-native-(reanimated|gesture-handler)/;

const LIBRARY = "a worklet in the library's source";
const CALLERS = "a parameter: every caller passes a worklet";
const RANDOM = "a parameter: on native, the worklets that call this pass the UI thread's own `Math.random`";

/** Why a call the scan cannot clear is safe on the UI thread, by `file: callee`, by `package: callee` where it is safe anywhere, or by `file: plain callee` for a function known to be plain. */
const EXCUSED: Record<string, string> = {
  "react-native-reanimated: cancelAnimation": LIBRARY,
  "react-native-reanimated: defineAnimation": LIBRARY,
  "react-native-reanimated: withDelay": LIBRARY,
  "react-native-reanimated: withSequence": LIBRARY,
  "react-native-reanimated: withSpring": LIBRARY,
  "react-native-reanimated: withTiming": LIBRARY,
  "react-native-worklets: isRNRuntime": LIBRARY,
  "react-native-worklets: scheduleOnRN": LIBRARY,
  "@shopify/react-native-skia: rect": LIBRARY,
  "react-native-turbo-haptics: triggerHaptics": "a native host function, which its docs allow in a worklet",
  "components/table/skiaDispose.ts: scheduleOnUI": "runs on web only, behind DISPOSE_PATHS",
  "components/table/air.ts: rng": RANDOM,
  "components/table/coneRain.ts: rng": RANDOM,
  "components/table/ember.ts: rng": RANDOM,
  "components/table/particles.ts: rng": RANDOM,
  "components/table/feltCanvas.tsx: now": "a prop: the rig's `now`, a worklet in `steppedLamp`; `createLampHold`'s plain one is made on web only",
  "components/table/hand.tsx: tapSelection": "`useSelection`'s `tap`, a worklet",
  "components/table/moments.tsx: fire": CALLERS,
  "components/table/noticeClock.ts: inner": "a Reanimated animation, whose factory is a worklet",
  "components/table/particleLayer.tsx: wake": "the worklet `useDuring` returns",
  "components/table/pile.tsx: BEATEN_EASING": "a worklet Reanimated's `Easing` returns",
  "components/table/pile.tsx: SCRIM_EASING": "a worklet Reanimated's `Easing` returns",
  "components/table/pile.tsx: SHADE_EASING": "a worklet Reanimated's `Easing` returns",
  "components/table/useBombBeat.ts: react": CALLERS,
  "components/table/useCardRects.ts: read": CALLERS,
  "components/table/useLampRig.ts: apply": CALLERS,
  "components/table/useLampRig.ts: then": "an optional parameter no caller passes",
  "components/table/useLampRig.ts: wake": "the worklet `useDuring` returns",
  "components/table/useLandingReaction.ts: react": CALLERS,
  "lib/motion.ts: plain arm": "called only where `isRNRuntime()`, on the JS thread",
  "lib/motion.ts: step": CALLERS,
};

/** `is` says what the callee is: "plain", "package x", or undefined where it cannot be followed to a definition. */
type Call = { file: string; line: number; name: string; is: string | undefined };

const keys = ({ file, name, is }: Call) => (is === "plain" ? [`${file}: plain ${name}`] : [`${file}: ${name}`, `${is?.replace("package ", "")}: ${name}`]);
const unexcused = (call: Call) => !keys(call).some((k) => k in EXCUSED);
const said =({ file, line, name, is }: Call) => `${file}:${line} calls ${name}, ${is === "plain" ? "a plain function" : (is ?? "which leads to no definition")}`;

/** Whether `node` is what the plugin makes of a worklet: `function xFactory([_worklet_1_init_data, …closure]) { … }([…])`. */
function isWorklet(node: types.Node): boolean {
  if (node.type !== "CallExpression" || node.callee.type !== "FunctionExpression") return false;
  const [closure] = node.arguments;
  const init = closure?.type === "ArrayExpression" ? closure.elements[0] : undefined;
  return init?.type === "Identifier" && /^_worklet_\d+_init_data$/.test(init.name);
}

const onDisk = (file: string) => (statSync(path.join(repoRoot, file), { throwIfNoEntry: false })?.isFile() ? readFileSync(path.join(repoRoot, file), "utf8") : undefined);
const nameOf = (node: types.Identifier | types.StringLiteral) => (node.type === "Identifier" ? node.name : node.value);

/** Reads one file at a time: how many worklets it holds, and each call one makes to a function that is not a worklet. */
function scanner(read: (file: string) => string | undefined) {
  const programs = new Map<string, NodePath<types.Program>>();

  function program(file: string): NodePath<types.Program> {
    const known = programs.get(file);
    if (known) return known;
    const { ast } = transformSync(read(file)!, {
      cwd: repoRoot,
      filename: path.join(repoRoot, file),
      babelrc: false,
      configFile: false,
      ast: true,
      code: false,
      parserOpts: { plugins: file.endsWith("x") ? ["typescript", "jsx"] : ["typescript"] },
      plugins: [[PLUGIN, { disableSourceMaps: true }]],
    })!;
    // The scopes still cached are the source's, from before the plugin wrapped its worklets.
    traverse.cache.clear();
    traverse(ast!, {
      Program(p) {
        programs.set(file, p);
        p.stop();
      },
    });
    return programs.get(file)!;
  }

  function exported(file: string, name: string): string | undefined {
    const body = program(file).get("body");
    for (const s of body) {
      if (s.isExportDefaultDeclaration() && name === "default") return kind(file, s.get("declaration") as NodePath);
      if (!s.isExportNamedDeclaration()) continue;
      if (name in s.getBindingIdentifiers()) return named(file, name, s);
      for (const x of s.node.specifiers) {
        if (x.type !== "ExportSpecifier" || nameOf(x.exported) !== name) continue;
        return s.node.source ? imported(file, s.node.source.value, x.local.name) : named(file, x.local.name, s);
      }
    }
    for (const s of body) {
      const via = s.isExportAllDeclaration() && localPath(file, s.node.source.value) !== null && imported(file, s.node.source.value, name);
      if (via) return via;
    }
    return undefined;
  }

  function imported(from: string, spec: string, name: string): string | undefined {
    const local = localPath(from, spec);
    if (local === null) return `package ${spec}`;
    const file = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => local + end).find((f) => read(f) !== undefined);
    return file && exported(file, name);
  }

  function named(file: string, name: string, at: NodePath): string | undefined {
    const binding = at.scope.getBinding(name);
    if (!binding) return undefined;
    const { path: def, scope } = binding;
    // A worklet's closure reaches it as its factory's parameter: outside the factory, the name is what it was in the source.
    if (binding.kind === "param" && isWorklet(scope.path.parent)) return named(file, name, scope.path.parentPath!);
    if (def.isFunctionDeclaration()) return "plain";
    if (def.isImportSpecifier()) return imported(file, (def.parent as types.ImportDeclaration).source.value, nameOf(def.node.imported));
    if (def.isImportDefaultSpecifier()) return imported(file, (def.parent as types.ImportDeclaration).source.value, "default");
    if (!def.isVariableDeclarator()) return undefined;
    const { id } = def.node;
    const init = def.get("init") as NodePath;
    if (id.type === "Identifier") return kind(file, init);
    const made = id.type === "ArrayPattern" && id.elements[0] === binding.identifier ? argumentOf(init, "useState") : undefined;
    return made?.isArrowFunctionExpression() ? kind(file, made.get("body") as NodePath) : undefined;
  }

  function kind(file: string, value: NodePath): string | undefined {
    if (isWorklet(value.node)) return "worklet";
    if (value.isFunction()) return "plain";
    if (value.isIdentifier()) return named(file, value.node.name, value);
    const kept = argumentOf(value, "useCallback");
    return kept && kind(file, kept);
  }

  return (file: string): { worklets: number; calls: Call[] } => {
    let worklets = 0;
    const calls: Call[] = [];
    program(file).traverse({
      Expression(call) {
        if (!call.isCallExpression() && !call.isOptionalCallExpression() && !call.isNewExpression()) return;
        if (isWorklet(call.node)) worklets++;
        const { callee, loc } = call.node;
        const def = callee.type === "Identifier" ? call.scope.getBinding(callee.name)?.path : undefined;
        const caller = within(call);
        if (callee.type !== "Identifier" || !def || !caller) return;
        // A function the calling worklet defines is made on the UI thread.
        const made = def.isVariableDeclarator() ? (def.get("init") as NodePath) : def;
        if (made.isFunction() && within(made) === caller) return;
        const is = named(file, callee.name, call);
        if (is !== "worklet") calls.push({ file, line: loc!.start.line, name: callee.name, is });
      },
    });
    return { worklets, calls };
  };
}

/** The innermost worklet `at` stands in. */
const within = (at: NodePath) => at.findParent((p) => isWorklet(p.node))?.node;

/** The first argument of a call to `hook`. */
function argumentOf(call: NodePath, hook: string): NodePath | undefined {
  return call.isCallExpression() && call.get("callee").isIdentifier({ name: hook }) ? call.get("arguments")[0] : undefined;
}

test("no worklet calls a plain function", { timeout: 120_000 }, () => {
  const scan = scanner(onDisk);
  const files = sourcesUnder(repoRoot, ["app", "components", "context", "lib"]).filter(([rel, source]) => !/\.web\.tsx?$|\.d\.ts$/.test(rel) && UI_CODE.test(source));
  const read = files.map(([rel]) => scan(rel));
  const worklets = read.reduce((n, r) => n + r.worklets, 0);
  assert.ok(worklets > 400, `the scan found only ${worklets} worklets: it is not reading the sources`);

  const calls = read.flatMap((r) => r.calls);
  assert.deepEqual(
    calls.filter(unexcused).map(said),
    [],
    'the UI thread throws on the device: add "worklet" to the callee, call it outside the worklet, or give in EXCUSED the reason it is safe',
  );
  const used = new Set(calls.flatMap(keys));
  assert.deepEqual(Object.keys(EXCUSED).filter((k) => !used.has(k)), [], "EXCUSED names a call no worklet makes");
});

/** What the scan says of `components/probe.tsx`, beside a module that exports `byTestId` as `helper`. */
function probe(source: string, helper = "(id: string) => id"): string[] {
  const files: Record<string, string> = {
    "components/probe.tsx": source,
    "components/probeFocus.ts":`export const byTestId = ${helper};\nexport function restoreFocus(ids: string[]) {}`,
  };
  return scanner((file) => files[file])("components/probe.tsx").calls.filter(unexcused).map(said);
}

const reaction = (body: string, setup = "") =>
  [
    'import { useAnimatedReaction } from "react-native-reanimated"; import { scheduleOnRN } from "react-native-worklets";',
    'import { byTestId, restoreFocus } from "@/components/probeFocus";',
    `export function Probe({ sv, given }: any) {${setup}`,
    `  useAnimatedReaction(() => sv.value, (now) => { ${body} });`,
    "}",
  ].join("\n");

test("the scan flags an imported plain helper called in a reaction's callback, and passes a worklet one", () => {
  const called = reaction('if (now) scheduleOnRN(restoreFocus, [byTestId("x")]);');
  assert.deepEqual(probe(called), ["components/probe.tsx:4 calls byTestId, a plain function"]);
  assert.deepEqual(probe(called, '(id: string) => { "worklet"; return id; }'), []);
});

test("the scan flags a plain function of the same file or component, however deep the worklet that calls it", () => {
  assert.deepEqual(probe('const meet = (a: number) => a > 1;\nexport function f(a: number) { "worklet"; return meet(a); }'), ["components/probe.tsx:2 calls meet, a plain function"]);
  assert.deepEqual(probe(reaction('sv.modify((v) => { "worklet"; return local(v); });', " const local = (v: number) => v;")), ["components/probe.tsx:4 calls local, a plain function"]);
  assert.deepEqual(probe(reaction("local?.(now);", " const local = (v: number) => v;")), ["components/probe.tsx:4 calls local, a plain function"]);
  assert.deepEqual(probe(reaction("kept(); made();", ' const kept = useCallback(() => { "worklet"; }, []); const [made] = useState(() => () => { "worklet"; });')), []);
});

test("the scan reports a callee it cannot follow", () => {
  assert.deepEqual(probe(reaction("given();")), ["components/probe.tsx:4 calls given, which leads to no definition"]);
  assert.deepEqual(probe(reaction("const { go } = given; go();")), ["components/probe.tsx:4 calls go, which leads to no definition"]);
  assert.deepEqual(probe('export function f(then?: () => void) { "worklet"; then?.(); }'), ["components/probe.tsx:1 calls then, which leads to no definition"]);
});

test("the scan follows a name the worklet itself declares, and passes a function it defines", () => {
  assert.deepEqual(probe(reaction("const f = byTestId; f(now);")), ["components/probe.tsx:4 calls f, a plain function"]);
  assert.deepEqual(probe(reaction("const f = () => now; function g() { return f(); } g();")), []);
});

test("an excuse for a callee the scan cannot follow does not cover a plain function of that name", () => {
  const wake = { file: "components/table/useLampRig.ts", line: 1, name: "wake" };
  assert.equal(unexcused({ ...wake, is: undefined }), false);
  assert.equal(unexcused({ ...wake, is: "plain" }), true);
});
