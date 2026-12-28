// tests/tooling/turnScheduleCallers.test.ts — one decision of when a seat acts, read only where a table keeps its clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import ts from "typescript";
import { sourcesUnder } from "../helpers/sourceScan.ts";
import { localPath } from "../helpers/specifiers.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const PRODUCTION = ["app", "components", "context", "lib", "server", "shared"];
const at = (...parts: string[]) => parts.join("/");
const MODULE = at("lib", "game", "turnSchedule.ts");

const READERS: Record<string, string[]> = {
  turnSchedule: [at("context", "offlineDriver.ts"), at("server", "game", "gameTurn.ts")],
  ROUND_RESULT_HOLD_MS: [at("lib", "timeline", "roundEnding.ts")],
  TURN_POLICY: [at("components", "turnTimerUi.ts")],
  BOT_THINK_MS: [at("server", "game", "gameTimers.ts")],
  STANDING_PASS_MS: [at("components", "table", "useStandingPass.ts")],
  offlineTurnSeconds: [at("components", "TurnClockRow.tsx"), at("context", "offlineDriver.ts")],
  OFFLINE_CLOCKS: [at("components", "TurnClockRow.tsx")],
  playingOut: [at("context", "offlineDriver.ts")],
  isOfflineClock: [at("context", "SettingsContext.tsx")],
  longestTurnSeconds: [],
};

const MODULE_PATH = MODULE.replace(/\.ts$/, "");
const isModule = (file: string, spec: string) => localPath(file, spec)?.replace(/\.ts$/, "") === MODULE_PATH;

/** Whether `text` reaches `name` at runtime: a named import or re-export, a namespace or star, or a dynamic import. */
function reaches(file: string, text: string, name: string): boolean {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const runtimeNames = (els: readonly (ts.ImportSpecifier | ts.ExportSpecifier)[]) => els.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text);
  let found = false;
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && isModule(file, node.moduleSpecifier.text)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      if (clause && !clause.isTypeOnly && bindings) found ||= ts.isNamespaceImport(bindings) || runtimeNames(bindings.elements).includes(name);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && isModule(file, node.moduleSpecifier.text) && !node.isTypeOnly) {
      const clause = node.exportClause;
      found ||= !clause || ts.isNamespaceExport(clause) || runtimeNames(clause.elements).includes(name);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      found ||= isModule(file, node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const readersOf = (name: string, sources: [string, string][]) =>
  sources.filter(([file, text]) => file !== MODULE && reaches(file, text, name)).map(([file]) => file).sort();

test("each turnSchedule export is read only where a table resolves it to its own clock", () => {
  const sources = sourcesUnder(root, PRODUCTION);
  assert.ok(sources.length > 200, `scanned only ${sources.length} production files`);
  for (const [name, readers] of Object.entries(READERS)) assert.deepEqual(readersOf(name, sources), readers, name);
});

test("probe: a planted reader is found by every route in, and a type-only import is not", () => {
  const planted: [string, string][] = [
    [at("components", "a.tsx"), 'import { BOT_THINK_MS, turnSchedule } from "@/lib/game/turnSchedule";'],
    [at("server", "b.ts"), 'import * as schedule from "../lib/game/turnSchedule.ts";'],
    [at("lib", "c.ts"), 'import { turnSchedule as when, type Gate } from "./game/turnSchedule.ts";'],
    [at("lib", "d.ts"), 'import type { Gate, TURN_POLICY } from "../game/turnSchedule.ts";'],
    [at("lib", "e.ts"), 'export { TURN_POLICY } from "./game/turnSchedule.ts";'],
    [at("lib", "f.ts"), 'export * from "./game/turnSchedule.ts";'],
    [at("app", "g.tsx"), 'const later = () => import("@/lib/game/turnSchedule");'],
    [at("lib", "h.ts"), 'import { type TURN_POLICY } from "./game/turnSchedule.ts";'],
  ];
  assert.deepEqual(readersOf("turnSchedule", planted), [at("app", "g.tsx"), at("components", "a.tsx"), at("lib", "c.ts"), at("lib", "f.ts"), at("server", "b.ts")]);
  assert.deepEqual(readersOf("TURN_POLICY", planted), [at("app", "g.tsx"), at("lib", "e.ts"), at("lib", "f.ts"), at("server", "b.ts")]);
  assert.deepEqual(readersOf("BOT_THINK_MS", planted), [at("app", "g.tsx"), at("components", "a.tsx"), at("lib", "f.ts"), at("server", "b.ts")]);
});
