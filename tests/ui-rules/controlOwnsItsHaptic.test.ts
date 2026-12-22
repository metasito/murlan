// A shared control buzzes on its own press, so a handler given to one that buzzes too is felt twice.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { sourcesUnder } from "../helpers/sourceScan.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const HANDLER: Record<string, string> = {
  MenuButton: "onPress", IconButton: "onPress", RailKnob: "onPress", SettingsRow: "onPress",
  Toggle: "onValueChange", SegmentedControl: "onSelect", ChoiceChips: "onChange",
};

const nameOf = (n: ts.Node, source: ts.SourceFile) => n.getText(source);

/** The controls in `text` whose handler, or a function of the same file it calls before any await, buzzes; and how many handlers were read. */
function doubled(file: string, text: string): { read: number; hits: string[] } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const local = new Map<string, ts.Node>();
  const index = (n: ts.Node): void => {
    if (ts.isFunctionDeclaration(n) && n.name && n.body) local.set(n.name.text, n.body);
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) local.set(n.name.text, n.initializer);
    ts.forEachChild(n, index);
  };
  index(source);
  const buzzes = (n: ts.Node, seen = new Set<string>()): boolean => {
    let awaited = false;
    const visit = (c: ts.Node): boolean => {
      if (awaited) return false;
      if (ts.isCallExpression(c)) {
        const callee = nameOf(c.expression, source);
        if (callee === "uiFeedback") return true;
        if (c.arguments.some(visit)) return true;
        return follow(callee);
      }
      if (ts.isAwaitExpression(c)) {
        const hit = visit(c.expression);
        awaited = true;
        return hit;
      }
      return ts.forEachChild(c, visit) ?? false;
    };
    const follow = (name: string): boolean => {
      const body = local.get(name);
      if (!body || seen.has(name)) return false;
      seen.add(name);
      return buzzes(body, seen);
    };
    return ts.isIdentifier(n) ? follow(n.text) : visit(n);
  };
  let read = 0;
  const hits: string[] = [];
  const scan = (n: ts.Node): void => {
    if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
      const tag = nameOf(n.tagName, source);
      const prop = (name: string) => n.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && nameOf(p.name, source) === name)?.initializer;
      const handler = Object.hasOwn(HANDLER, tag) ? prop(HANDLER[tag]) : undefined;
      if (handler && ts.isJsxExpression(handler) && handler.expression) {
        read++;
        const silent = prop("haptic")?.getText(source) === "{null}";
        if (!silent && buzzes(handler.expression)) hits.push(`${file}: <${tag}> at line ${source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1}`);
      }
    }
    ts.forEachChild(n, scan);
  };
  scan(source);
  return { read, hits };
}

test("the scan sees a buzz inline, through a named handler and through what that calls, and not one after an await or under haptic={null}", () => {
  const planted = (jsx: string) =>
    doubled("x.tsx", `const save = () => { uiFeedback("medium"); }; function go() { save(); } async function later() { await post(); uiFeedback("success"); } const x = ${jsx};`).hits.length;
  assert.equal(planted('<MenuButton onPress={() => { uiFeedback("light"); }} />'), 1);
  assert.equal(planted("<IconButton onPress={save} />"), 1);
  assert.equal(planted("<Toggle onValueChange={(v) => go()} />"), 1);
  assert.equal(planted("<MenuButton onPress={later} />"), 0);
  assert.equal(planted("<MenuButton onPress={save} haptic={null} />"), 0);
  assert.equal(planted("<Pressable onPress={save} />"), 0);
});

test("no handler given to a control that buzzes calls uiFeedback itself", () => {
  const found = sourcesUnder(repoRoot, ["app", "components"], /\.tsx$/).map(([file, text]) => doubled(file, text));
  const read = found.reduce((n, f) => n + f.read, 0);
  assert.ok(read >= 60, `only ${read} handlers read: the controls were renamed, or the scan is broken`);
  assert.deepEqual(found.flatMap((f) => f.hits), []);
});
