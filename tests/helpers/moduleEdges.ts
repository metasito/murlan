import ts from "typescript";
import { localPath } from "./specifiers.ts";

export interface Edge {
  from: string;
  to: string;
  spec: string;
  /** True when `to` is a repository path, false when it is a package. */
  local: boolean;
  via: "import" | "require" | "mock";
  gated: boolean;
  /** An `import()`: on web, Metro splits its module out of the first load. */
  dynamic: boolean;
}

function resolveSpec(file: string, spec: string): { to: string; local: boolean } {
  const path = localPath(file, spec);
  return { to: (path ?? spec).replace(/\.(tsx?|mjs|js)$/, "").replace(/\/index$/, ""), local: path !== null };
}

const typeOnly = (clause: ts.ImportClause | undefined): boolean =>
  !!clause &&
  (clause.phaseModifier === ts.SyntaxKind.TypeKeyword ||
    (!clause.name &&
      !!clause.namedBindings &&
      ts.isNamedImports(clause.namedBindings) &&
      clause.namedBindings.elements.length > 0 &&
      clause.namedBindings.elements.every((e) => e.isTypeOnly)));

function isDiagnosticsGate(node: ts.Expression, source: ts.SourceFile): boolean {
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    node.left.getText(source) === "process.env.EXPO_PUBLIC_DIAGNOSTICS" &&
    ts.isStringLiteral(node.right) &&
    node.right.text === "1"
  );
}

/** Every module `text` loads; `types` also counts the imports and exports a compiler erases. */
export function moduleEdges(file: string, text: string, { types = false } = {}): Edge[] {
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const out: Edge[] = [];
  const add = (spec: string, via: Edge["via"], gated: boolean, dynamic = false) =>
    out.push({ from: file, ...resolveSpec(file, spec), spec, via, gated, dynamic });
  const visit = (node: ts.Node, gated: boolean): void => {
    if (ts.isImportDeclaration(node) && (types || !typeOnly(node.importClause)) && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node.moduleSpecifier.text, "import", false);
    }
    if (ts.isImportEqualsDeclaration(node) && (types || !node.isTypeOnly) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      add(node.moduleReference.expression.text, "require", false);
    }
    if (ts.isExportDeclaration(node) && (types || !node.isTypeOnly) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      add(node.moduleSpecifier.text, "import", false);
    }
    if (ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      const spec = node.arguments[0].text;
      const callee = node.expression.getText(source);
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) add(spec, "import", gated, true);
      else if (callee === "require" || callee === "jest.requireActual") add(spec, "require", gated);
      else if (/^jest\.(mock|doMock|setMock|unstable_mockModule)$/.test(callee)) add(spec, "mock", gated);
    }
    if (ts.isConditionalExpression(node) && isDiagnosticsGate(node.condition, source)) {
      visit(node.condition, gated);
      visit(node.whenTrue, true);
      visit(node.whenFalse, gated);
      return;
    }
    ts.forEachChild(node, (child) => visit(child, gated));
  };
  visit(source, false);
  return out;
}
