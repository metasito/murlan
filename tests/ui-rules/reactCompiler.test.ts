// tests/ui-rules/reactCompiler.test.ts — every screen and component stays under the
// React Compiler.
//
// app.json turns on `experiments.reactCompiler`, which babel-preset-expo turns
// into babel-plugin-react-compiler on a panic threshold that swallows failures:
// a component the compiler cannot handle is left uncompiled with no error and
// no warning, and the hand is rebuilt three to five times per move. So this
// compiles the app the way the build does and reads the plugin's
// own diagnostics, rather than grepping for the shapes that cause a bailout —
// there are several, and only the compiler knows which of them are present.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ADOPTED, SHIPPED } from "../helpers/adoptedHookRules.ts";
import { runBin } from "../../scripts/lib/proc.mjs";
import {
  bailouts,
  presetRequire,
  reactCompiler,
  reactCompilerOptions,
  runtimeModule,
} from "../../scripts/build/reactCompilerOptions.mjs";
import { scanSources, sourcesUnder } from "../helpers/sourceScan.ts";
import { cacheFor, sharedCheckout } from "../helpers/cacheDir.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// `npm ls`, unlike `require()`, needs a real `node_modules` in its own cwd — only the shared
// checkout is guaranteed to have one.
const sharedInstall = sharedCheckout();
const require = createRequire(path.join(repoRoot, "package.json"));
const { transformSync } = require("@babel/core");

/** Occurrences of `name` in the dependency graph, not on disk: hoisting moves a copy without adding one. */
function occurrencesInTree(name: string): number {
  const tree = JSON.parse(
    runBin("npm", ["ls", name, "--all", "--json"], { cwd: sharedInstall, encoding: "utf8" }) as string
  ) as { dependencies?: Record<string, { dependencies?: unknown }> };
  let count = 0;
  const walk = (deps: Record<string, { dependencies?: unknown }> | undefined) => {
    if (!deps) return;
    for (const [pkgName, node] of Object.entries(deps)) {
      if (pkgName === name) count++;
      walk(node.dependencies as Record<string, { dependencies?: unknown }> | undefined);
    }
  };
  walk(tree.dependencies);
  return count;
}

test("the compiler under test is the one babel-preset-expo builds with", () => {
  const built = presetRequire("babel-plugin-react-compiler/package.json").version;
  const declared = { ...packageJson().dependencies, ...packageJson().devDependencies };
  assert.ok(
    !("babel-plugin-react-compiler" in declared),
    "package.json declares babel-plugin-react-compiler directly — babel-preset-expo already " +
      `provides ${built}; do not add a second copy to package.json`
  );
  assert.equal(
    occurrencesInTree("babel-plugin-react-compiler"),
    1,
    "the dependency tree resolves babel-plugin-react-compiler through more than one logical " +
      "consumer — babel-preset-expo must stay the only one"
  );
});

function packageJson(): { dependencies?: Record<string, string>; devDependencies?: Record<string, string> } {
  return JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
}

/**
 * A hook, by the only rule the compiler itself goes by: the name. Matching the
 * definition as well as the call is deliberate — a file that only declares
 * `useFoo` is exactly the file this was blind to — and `[(=]` rather than `\(`
 * so that an arrow-defined `export const useFoo = …` counts as a definition.
 *
 * Loose on purpose. A `.ts` file swept in that has no hook in it compiles clean
 * and costs a few milliseconds; one left out ships unmemoized and says nothing,
 * which is the defect this widening exists to end (docs/agents/RULES.md rule 6).
 */
const CALLS_A_HOOK = /\buse[A-Z]\w*\s*[(=]/;

/**
 * `.tsx` unconditionally, and `.ts` when it holds a hook.
 *
 * A hook extracted into a plain `.ts` file bails out for the same reasons and at
 * the same cost as one in a component, and the compiler skips the whole file in
 * silence. `components/useTableFeedback.ts` shipped that way for the life of
 * this gate.
 */
function compiledUnder(dir: string): string[] {
  return sourcesUnder(repoRoot, [dir])
    .filter(([rel, text]) => rel.endsWith(".tsx") || CALLS_A_HOOK.test(text))
    .map(([rel]) => rel);
}

/** `lib/` holds hooks too, and the production build compiles whatever the app imports. */
const COMPILED = ["app", "components", "context", "lib"].flatMap(compiledUnder);

const COMPILER_OPTIONS = reactCompilerOptions();

const OPTIONS_OWNER = "scripts/build/reactCompilerOptions.mjs";

// The field names come from the options themselves rather than a list here,
// which is why the scan is narrowed to files that configure the compiler at
// all: two of those names are ninety unrelated object keys across tests/.
test(`only ${OPTIONS_OWNER} writes out a field of the compiler's options`, () => {
  const configuringFiles = sourcesUnder(repoRoot, ["scripts", "tests"], /\.(?:mjs|cjs|js|ts|tsx)$/).filter(
    ([file, source]) => file !== OPTIONS_OWNER && /react-?compiler/i.test(source)
  );
  assert.ok(
    configuringFiles.length > 0,
    `no file outside ${OPTIONS_OWNER} mentions the react compiler any more, so this scan passes ` +
      `by reaching nothing`
  );
  assert.deepEqual(
    scanSources(new RegExp(`\\b(?:${Object.keys(COMPILER_OPTIONS).join("|")})\\s*:`, "g"), configuringFiles),
    [],
    `a field of babel-preset-expo's compiler options is written out here as well as derived in ` +
      `${OPTIONS_OWNER}. A copy is what its holder compiles with until an SDK bump moves the ` +
      `preset and leaves it green about a compiler the build does not use — call ` +
      `\`reactCompilerOptions()\` instead`
  );
});

type Bailout = { kind: string; line?: number; reason: string };

type CompileResult = { bailouts: Bailout[]; memoized: string[] };

const compiledCache = cacheFor("murlan-react-compiler", [fileURLToPath(import.meta.url)]);

/** One file's bailouts and, for a TABLE file, its memoized functions, from the cache when these exact bytes compiled under today's key before. */
function compileResult(rel: string, source?: string): CompileResult {
  const text = source ?? readFileSync(path.join(repoRoot, rel), "utf8");
  const entry = path.join(compiledCache, `${createHash("sha256").update(`${rel}\0${text}`).digest("hex")}.json`);
  try {
    return JSON.parse(readFileSync(entry, "utf8")) as CompileResult;
  } catch {
    const result = compileUncached(rel, text);
    // Another key's run prunes this directory, so a write that loses that race is just not kept.
    const partial = `${entry}.${process.pid}`;
    try {
      writeFileSync(partial, JSON.stringify(result));
      renameSync(partial, entry);
    } catch {}
    return result;
  }
}

const bailoutsIn = (rel: string, source?: string) => compileResult(rel, source).bailouts;

type Node = { type?: string; [key: string]: unknown };

const NAME_CARRIERS = new Set([
  "CallExpression",
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "ParenthesizedExpression",
]);

function memoizedIn(program: Node): string[] {
  const runtime = (program.body as Node[])
    .filter((n) => n.type === "ImportDeclaration" && (n.source as Node).value === runtimeModule(COMPILER_OPTIONS))
    .flatMap((n) => (n.specifiers as Node[]).map((s) => (s.local as Node).name as string));
  const names: string[] = [];
  const opensOnCache = (fn: Node) => {
    const first = ((fn.body as Node).body as Node[] | undefined)?.[0];
    const init = first?.type === "VariableDeclaration" ? ((first.declarations as Node[])[0].init as Node | null) : null;
    return init?.type === "CallExpression" && runtime.includes((init.callee as Node).name as string);
  };
  const walk = (node: unknown, name: string | null) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, name));
    const n = node as Node;
    const own = n.type === "FunctionDeclaration" ? ((n.id as Node | null)?.name as string) : name;
    if (/Function/.test(n.type ?? "") && own && opensOnCache(n)) names.push(own);
    const passed =
      n.type === "VariableDeclarator" ? ((n.id as Node).name as string) : NAME_CARRIERS.has(n.type ?? "") ? name : null;
    for (const [key, child] of Object.entries(n)) {
      if (key === "loc" || key === "leadingComments" || key === "trailingComments") continue;
      walk(child, passed);
    }
  };
  walk(program, null);
  return names;
}

function compileUncached(rel: string, source: string): CompileResult {
  const events: unknown[] = [];
  const { ast } = transformSync(source, {
    filename: path.join(repoRoot, rel),
    babelrc: false,
    configFile: false,
    ast: true,
    code: false,
    parserOpts: { plugins: ["jsx", "typescript"] },
    plugins: [
      [
        reactCompiler.default ?? reactCompiler,
        { ...COMPILER_OPTIONS, logger: { logEvent: (_f: string, e: unknown) => events.push(e) } },
      ],
    ],
  });
  return {
    bailouts: bailouts(events, ast.program, COMPILER_OPTIONS).map(({ kind, line, reason }: Bailout) => ({ kind, line, reason })),
    memoized: rel in TABLE ? memoizedIn(ast.program) : [],
  };
}

const TABLE: Record<string, readonly string[]> = {
  "app/game.tsx": ["GameScreen"],
  "app/(online)/game.tsx": ["OnlineGameScreen"],
  "components/GameTable.tsx": ["GameTable"],
  "components/table/hand.tsx": ["StraightHand"],
  "components/table/pile.tsx": ["PileLayer"],
  "components/table/seats.tsx": ["OpponentSeat"],
  "components/table/actions.tsx": ["GiocaButton", "PassaButton"],
  "components/table/chrome.tsx": ["ControlRail"],
  "components/table/deal.tsx": ["DealFlights"],
};

test("every screen and component compiles with no bailouts", { timeout: 240_000 }, () => {
  const failures = COMPILED.flatMap((rel) =>
    bailoutsIn(rel).map((e) => `${e.line == null ? rel : `${rel}:${e.line}`} — ${e.reason}`)
  );
  assert.deepEqual(
    failures,
    [],
    "the React Compiler silently skipped these. In a production build they ship unmemoized and " +
      "the whole subtree is rebuilt on every render. Compile the file on its own with " +
      "`node scripts/bench/react-compiler-probe.mjs <file>` to see why"
  );
});

test("a file-wide opt-out is a bailout the gate reports", () => {
  const rel = "context/GameContext.tsx";
  const source = readFileSync(path.join(repoRoot, rel), "utf8");
  assert.deepEqual(bailoutsIn(rel, source), [], `${rel} bails out already, so this proves nothing`);
  assert.deepEqual(
    bailoutsIn(rel, `"use no memo";\n${source}`).map((e) => e.kind),
    ["FileOptOut"],
    `a \`"use no memo"\` at the top of ${rel} compiled every function and shipped none of them, ` +
      "and the gate over every file did not say so"
  );
});

function unmemoized(rel: string, source?: string): string[] {
  const { memoized } = compileResult(rel, source);
  return TABLE[rel].filter((name) => !memoized.includes(name)).map((name) => `${rel} — ${name}`);
}

test("the game screens and the table's views ship memoized", { timeout: 240_000 }, () => {
  assert.deepEqual(
    Object.keys(TABLE).flatMap((rel) => unmemoized(rel)),
    [],
    "the compiler's output for these does not open on its cache, so they render unmemoized and " +
      "rebuild their subtree on every render. A renamed component is renamed here too"
  );
});

const GAME_TABLE_SIGNATURE = /^export function GameTable\(\{\s*(\w+)[\s\S]*?^\}: GameTableProps\) \{$/m;

test("an opt-out or a bailout in GameTable is what the table gate refuses", () => {
  const rel = "components/GameTable.tsx";
  const { source, match } = anchored(rel, GAME_TABLE_SIGNATURE, "`export function GameTable({ … }: GameTableProps) {`");
  const at = match.index + match[0].length;
  const inBody = (line: string) => `${source.slice(0, at)}\n  ${line}${source.slice(at)}`;
  const refused = [`${rel} — GameTable`];
  const optedOut = inBody(`"use no memo";`);
  assert.deepEqual(unmemoized(rel, optedOut), refused);
  assert.ok(
    bailoutsIn(rel, optedOut).some((e) => e.kind === "CompileSkip"),
    "a `\"use no memo\"` in GameTable is no longer reported by the gate over every file"
  );
  assert.deepEqual(unmemoized(rel, `"use no memo";\n${source}`), refused);
  assert.deepEqual(
    unmemoized(rel, inBody(`(${match[1]} as { probe?: number }).probe = 1;`)),
    refused,
    `mutating the prop \`${match[1]}\` in GameTable no longer costs it its compilation`
  );
});

/** Where a counterfactual injects: a construct the file holds, never an exact line of it. */
function anchored(rel: string, construct: RegExp, what: string) {
  const source = readFileSync(path.join(repoRoot, rel), "utf8");
  const match = construct.exec(source);
  assert.ok(
    match,
    `${rel} holds no ${what}, which is where this counterfactual injects. Re-anchor it on ` +
      `another construct the file does have — never on an exact line of it`
  );
  return { source, match };
}

const STATE_DECLARATION = /^([ \t]*)const \[\w+, set\w+\] = useState/m;

/**
 * A render-time ref write, in the body that declares the file's first piece of
 * state. It goes *before* that declaration and refers to nothing the file
 * declares, so neither a rename nor an initializer spanning lines can put it
 * anywhere but the top level of the body.
 */
function withRenderTimeRefWrite(rel: string): string {
  const { source, match } = anchored(rel, STATE_DECLARATION, "`const [x, setX] = useState…` declaration");
  const at = match.index;
  return `${source.slice(0, at)}${match[1]}const probeRef = useRef(null);\n${match[1]}probeRef.current = 1;\n${source.slice(at)}`;
}

/** Distinguishes an injection the compiler never saw from one it tolerated. */
function reasonsFor(rel: string, patched: string): string[] {
  const reasons = bailoutsIn(rel, patched).map((e) => e.reason);
  assert.notEqual(
    reasons.length,
    0,
    `${rel} compiled clean with the bailout injected, so it landed outside every function the ` +
      `compiler visits — anchor this counterfactual inside one`
  );
  return reasons;
}

// The gate once walked `.tsx` only, and `components/useTableFeedback.ts` shipped uncompiled.
test("a bailout in a plain .ts hook is what the widened gate catches", () => {
  const rel = "components/useHandOrder.ts";
  assert.ok(
    COMPILED.includes(rel),
    `${rel} is not in COMPILED — the .ts half of the gate is reaching nothing`
  );
  assert.ok(
    COMPILED.some((f) => f.startsWith("lib/")) && COMPILED.some((f) => f.startsWith("context/")),
    "no lib/ or context/ file reaches the gate"
  );
  const reasons = reasonsFor(rel, withRenderTimeRefWrite(rel));
  assert.ok(
    reasons.some((r) => r.includes("Cannot access refs during render")),
    `a render-time ref write in ${rel} compiled clean; the .ts half of the gate cannot fail`
  );
});

/** The react-hooks rules whose suppression costs a component its compilation, asked of the compiler (ADR-0005). */
const CHARGED_FOR = SHIPPED.filter((rule) =>
  bailoutsIn(
    "components/suppressionProbe.tsx",
    `import { useState } from "react";
  export function Probe() {
    const [n, setN] = useState(0);
    // eslint-disable-next-line ${rule}
    return <div onClick={() => setN(n + 1)}>{n}</div>;
  }
`
  ).some(({ reason }) => reason.includes("ESLint"))
);

test("the compiler charges for a suppression, and for none of the three rules #891 adopted", () => {
  assert.ok(CHARGED_FOR.length > 0, "the probe no longer reaches the compiler, or the plugin dropped the mechanism");
  assert.deepEqual(ADOPTED.filter((rule) => CHARGED_FOR.includes(rule)), [], "ADR-0005 rests on the compiler not charging for these");
});
