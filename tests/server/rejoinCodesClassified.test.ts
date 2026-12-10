import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { isRejoinCode, rejoinFailure } from "../../server/socket/rejoinFailure.ts";
import { NOT_AN_ANSWER, rejoinEnds } from "../../shared/rejoin.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const PRODUCERS = ["server/game/tableRouter.ts", "server/socket/socketSafety.ts"];
const OFF_THE_REJOIN_PATH = new Set(["CLIENT_OUTDATED"]);

function producedCodes(source: string, fileName: string): string[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "code" &&
      ts.isStringLiteralLike(node.initializer)
    ) {
      found.add(node.initializer.text);
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const first = node.arguments[0];
      if ((node.expression.text === "refusal" || node.expression.text === "refuse") && first && ts.isStringLiteralLike(first)) {
        found.add(first.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...found];
}

function misclassified(codes: string[], map: (c: string) => string): string[] {
  return codes.filter(
    (c) => !(isRejoinCode(c) || NOT_AN_ANSWER.has(c)) || rejoinEnds(map(c)) !== !NOT_AN_ANSWER.has(c)
  );
}

const produced = (file: string): string[] => producedCodes(readFileSync(path.join(REPO_ROOT, file), "utf8"), file);

test("every code the router and the limiter produce is classified, and only a verdict ends a rejoin", () => {
  const all = PRODUCERS.flatMap(produced).filter((c) => !OFF_THE_REJOIN_PATH.has(c));
  assert.deepEqual(misclassified(all, (c) => rejoinFailure(c, "R").code), []);
});

test("the scan reads what it guards", () => {
  for (const file of PRODUCERS) assert.ok(produced(file).length > 0, `${file} yields no codes`);
  const union = new Set(PRODUCERS.flatMap(produced));
  for (const c of ["TABLE_UNREACHABLE", "UNKNOWN_ACTION", "NO_LIVE_GAME", "SERVER_ERROR", "RATE_LIMITED", "INVALID_PAYLOAD"]) {
    assert.ok(union.has(c), `${c} is not found in the producers`);
  }
});

test("a transient code mapped to a verdict is flagged", () => {
  assert.deepEqual(misclassified(["TABLE_UNREACHABLE"], () => "GAME_NOT_FOUND"), ["TABLE_UNREACHABLE"]);
});

test("a new code nobody classified is flagged", () => {
  const codes = producedCodes('const X = { ok: false, code: "OWNER_DRAINING" };', "x.ts");
  assert.deepEqual(misclassified(codes, (c) => rejoinFailure(c, "R").code), ["OWNER_DRAINING"]);
});
