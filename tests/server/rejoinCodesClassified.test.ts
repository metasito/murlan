import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { isRejoinCode, rejoinFailure } from "../../server/socket/rejoinFailure.ts";
import { notAnAnswer, refusalKind } from "../../shared/rejoin.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
/** `within` scopes a file whose other functions answer other actions. */
const PRODUCERS: { file: string; within?: string }[] = [
  { file: "server/game/tableRouter.ts" },
  { file: "server/socket/socketSafety.ts" },
  { file: "server/game/tableHandlers.ts", within: "rejoinAction" },
];
const OFF_THE_REJOIN_PATH = new Set(["CLIENT_OUTDATED"]);

function declaredIn(scope: ts.Node, name: string): ts.VariableDeclaration | undefined {
  let found: ts.VariableDeclaration | undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) found ??= node;
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return found;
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
      for (const c of literals(declaredIn(root, "code")?.initializer)) found.add(c);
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
    return refusalKind(map(c)) !== (notAnAnswer(c) ? "transient" : "verdict");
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
  assert.deepEqual(rejoin.toSorted(), ["SEAT_RELEASED", "UNAUTHORIZED"]);
});

test("a code bound in a ternary and returned by shorthand is read, and only inside the scoped function", () => {
  const source = 'function other() { return { ok: false, code: "ELSEWHERE" }; }\n' +
    'function f(x: boolean) { const code = x ? "A" : "B"; return { ok: false, code }; }';
  assert.deepEqual(producedCodes(source, "x.ts", "f").toSorted(), ["A", "B"]);
  assert.deepEqual(producedCodes(source, "x.ts", "gone"), []);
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
