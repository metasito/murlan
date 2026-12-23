import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { isRejoinCode, rejoinFailure } from "../../server/socket/rejoinFailure.ts";
import { refusalKind } from "../../shared/rejoin.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
/** `within` scopes a file whose other functions answer other actions. */
const PRODUCERS: { file: string; within?: string }[] = [
  { file: "server/game/tableRouter.ts" },
  { file: "server/socket/socketSafety.ts" },
  { file: "server/game/tableHandlers.ts", within: "rejoinAction" },
];
const OFF_THE_REJOIN_PATH = new Set(["CLIENT_OUTDATED"]);

/** Stands for a shorthand `code` the scan cannot resolve: classified nowhere, so the test fails on it. */
const UNRESOLVED = "<a shorthand code with no declaration in scope>";

const owningFunction = (node: ts.Node): ts.Node | undefined => {
  let p = node.parent;
  while (p && !ts.isFunctionLike(p)) p = p.parent;
  return p;
};

/**
 * Every binding named `name` in `scope` that `use` can see, one owned by the module or by a function
 * enclosing `use`: a `const` read for its literals; a parameter or a destructured one forwards a code
 * from elsewhere.
 */
function declaredIn(scope: ts.Node, use: ts.Node, name: string): { initializers: (ts.Expression | undefined)[]; forwarded: boolean } {
  const enclosing = new Set<ts.Node>();
  for (let p = use.parent; p; p = p.parent) enclosing.add(p);
  const visible = (node: ts.Node): boolean => {
    const owner = owningFunction(node);
    return owner === undefined || enclosing.has(owner);
  };
  const initializers: (ts.Expression | undefined)[] = [];
  let forwarded = false;
  const visit = (node: ts.Node): void => {
    const named = (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name) && node.name.text === name;
    if (named && visible(node)) {
      if (ts.isVariableDeclaration(node)) initializers.push(node.initializer);
      else forwarded = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return { initializers, forwarded };
}

/** The literals `expr` can be: itself, or either arm of a ternary. */
function literals(expr: ts.Expression | undefined): string[] {
  if (!expr) return [];
  if (ts.isStringLiteralLike(expr)) return [expr.text];
  if (ts.isParenthesizedExpression(expr)) return literals(expr.expression);
  if (ts.isConditionalExpression(expr)) return [...literals(expr.whenTrue), ...literals(expr.whenFalse)];
  return [];
}

function producedCodes(source: string, fileName: string, within?: string): string[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  let scope: ts.Node | undefined = sf;
  if (within) {
    scope = undefined;
    const find = (node: ts.Node): void => {
      if (ts.isFunctionDeclaration(node) && node.name?.text === within) scope ??= node;
      ts.forEachChild(node, find);
    };
    find(sf);
    if (!scope) return [];
  }
  const root = scope;
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === "code") {
      for (const c of literals(node.initializer)) found.add(c);
    }
    if (ts.isShorthandPropertyAssignment(node) && node.name.text === "code") {
      const { initializers, forwarded } = declaredIn(root, node, "code");
      if (initializers.length === 0 && !forwarded) found.add(UNRESOLVED);
      for (const c of initializers.flatMap(literals)) found.add(c);
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const first = node.arguments[0];
      if ((node.expression.text === "refusal" || node.expression.text === "refuse") && first && ts.isStringLiteralLike(first)) {
        found.add(first.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return [...found];
}

/** A code is classified when the rejoin forwards it or the table lists it, and its kind survives being sent. */
function misclassified(codes: string[], map: (c: string) => string): string[] {
  return codes.filter((c) => {
    if (!isRejoinCode(c) && refusalKind(c) === undefined) return true;
    return refusalKind(map(c)) !== (refusalKind(c) ?? "verdict");
  });
}

const produced = ({ file, within }: (typeof PRODUCERS)[number]): string[] =>
  producedCodes(readFileSync(path.join(REPO_ROOT, file), "utf8"), file, within);

test("every code the router, the limiter and the rejoin produce is classified, and only a verdict ends a rejoin", () => {
  const all = PRODUCERS.flatMap(produced).filter((c) => !OFF_THE_REJOIN_PATH.has(c));
  assert.deepEqual(misclassified(all, (c) => rejoinFailure(c, "R").code), []);
});

test("the scan reads what it guards", () => {
  for (const p of PRODUCERS) assert.ok(produced(p).length > 0, `${p.file} ${p.within ?? ""} yields no codes`);
  const union = new Set(PRODUCERS.flatMap(produced));
  for (const c of ["TABLE_UNREACHABLE", "UNKNOWN_ACTION", "NO_LIVE_GAME", "SERVER_ERROR", "RATE_LIMITED", "INVALID_PAYLOAD"]) {
    assert.ok(union.has(c), `${c} is not found in the producers`);
  }
  const rejoin = produced(PRODUCERS.find((p) => p.within === "rejoinAction")!);
  assert.deepEqual(rejoin.toSorted(), ["NO_LIVE_GAME", "SEATED_ELSEWHERE", "SEAT_RELEASED", "UNAUTHORIZED"]);
});

test("a code bound in a ternary and returned by shorthand is read, and only inside the scoped function", () => {
  const source = 'function other() { return { ok: false, code: "ELSEWHERE" }; }\n' +
    'function f(x: boolean) { const code = x ? "A" : "B"; return { ok: false, code }; }';
  assert.deepEqual(producedCodes(source, "x.ts", "f").toSorted(), ["A", "B"]);
  assert.deepEqual(producedCodes(source, "x.ts", "gone"), []);
});

test("every `code` bound in the scope is read, and a shorthand `code` bound nowhere fails the scan", () => {
  const two = 'function f(x: number) { if (x) { const code = "A"; return { ok: false, code }; } const code = "B"; return { ok: false, code }; }';
  assert.deepEqual(producedCodes(two, "x.ts", "f").toSorted(), ["A", "B"]);
  const unbound = "function f() { return { ok: false, code }; }";
  assert.deepEqual(misclassified(producedCodes(unbound, "x.ts", "f"), (c) => c), [UNRESOLVED]);
  const forwarded = "function f({ code }: { code: string }) { return { ok: false, code }; }";
  assert.deepEqual(producedCodes(forwarded, "x.ts", "f"), []);
});

test("a `code` bound in a function the shorthand is not inside does not resolve it", () => {
  const sibling = 'function decoy(code: string) { return code; } function f() { return { ok: false, code }; }';
  assert.deepEqual(producedCodes(sibling, "x.ts"), [UNRESOLVED]);
  const nested = 'function f() { const g = ({ code }: { code: string }) => code; const h = () => { const code = "X"; return code; }; return { ok: false, code }; }';
  assert.deepEqual(producedCodes(nested, "x.ts", "f"), [UNRESOLVED]);
});

test("a transient code mapped to a verdict is flagged", () => {
  assert.deepEqual(misclassified(["TABLE_UNREACHABLE"], () => "GAME_NOT_FOUND"), ["TABLE_UNREACHABLE"]);
});

test("a verdict mapped to a code the client does not list is flagged", () => {
  assert.deepEqual(misclassified(["SEAT_RELEASED"], () => "SOMETHING_NEW"), ["SEAT_RELEASED"]);
});

test("a new code nobody classified is flagged", () => {
  const codes = producedCodes('const X = { ok: false, code: "OWNER_DRAINING" };', "x.ts");
  assert.deepEqual(misclassified(codes, (c) => rejoinFailure(c, "R").code), ["OWNER_DRAINING"]);
});
