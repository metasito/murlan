// tests/ui-rules/renameCopy.test.ts — the ways a rename can fail read as different sentences.
//
// Copy that distinguishes nothing looks exactly like copy that works: every
// path shows *a* message, every locale has *a* string, and the player is told
// "something went wrong" every time. So the assertion is that the sentences
// differ from each other, in every language, rather than that each exists.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { SUPPORTED_LOCALES, catalogs, type Locale } from "../../shared/i18n.ts";

const calls = (node: ts.Node, name: string): ts.CallExpression[] => {
  const out: ts.CallExpression[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) out.push(n);
    ts.forEachChild(n, visit);
  };
  visit(node);
  return out;
};

/** The catch clauses of every `try` whose block calls `rename(...)`. */
function renameCatchClauses(source: string): ts.CatchClause[] {
  const sf = ts.createSourceFile("profile.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: ts.CatchClause[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isTryStatement(n) && n.catchClause && calls(n.tryBlock, "rename").length > 0) out.push(n.catchClause);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function catchRendersServer(source: string): boolean {
  const clauses = renameCatchClauses(source);
  return (
    clauses.length > 0 &&
    clauses.every((c) =>
      calls(c.block, "setError").some((call) => {
        const arg = call.arguments[0];
        return !!arg && ts.isCallExpression(arg) && ts.isIdentifier(arg.expression) && arg.expression.text === "serverErrorMessage";
      })
    )
  );
}

/** Every distinct thing a player can be told about a refused rename. */
const FAILURE_KEYS = [
  // Codes the server emits.
  "server.USERNAME_TOO_SHORT",
  "server.USERNAME_TOO_LONG",
  "server.USERNAME_INVALID_CHARS",
  "server.USERNAME_NOT_ALLOWED",
  "server.USERNAME_TAKEN",
  "server.RENAME_RATE_LIMITED",
  // …and the one for a failure that was not the server answering at all.
  "profile.renameFailed",
] as const;

describe("a refused rename says which refusal it was", () => {
  test("every failure has a sentence in every locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const key of FAILURE_KEYS) {
        const value = catalogs[locale as Locale][key];
        assert.ok(value, `${locale} is missing ${key}`);
        assert.ok(value.trim().length > 0, `${locale}'s ${key} is blank`);
      }
    }
  });

  test("no two of them are the same sentence, in any locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      const seen = new Map<string, string>();
      for (const key of FAILURE_KEYS) {
        const value = catalogs[locale as Locale][key];
        const first = seen.get(value);
        assert.equal(
          first,
          undefined,
          `${locale}: ${key} and ${first} are the same sentence, so the player cannot tell them apart`
        );
        seen.set(value, key);
      }
    }
  });

  // A number hardcoded into the copy drifts the moment the rule moves.
  test("every sentence with a bound interpolates it rather than naming it", () => {
    const bounds = {
      "server.USERNAME_TOO_SHORT": ["min"],
      "server.USERNAME_TOO_LONG": ["max"],
      "server.PASSWORD_TOO_SHORT": ["min"],
      "server.PASSWORD_TOO_LONG": ["max"],
      "auth.usernameRule": ["min", "max"],
      "auth.passwordRule": ["min"],
    } as const;
    for (const locale of SUPPORTED_LOCALES) {
      for (const [key, names] of Object.entries(bounds) as [keyof typeof bounds, readonly string[]][]) {
        const sentence = catalogs[locale as Locale][key];
        for (const name of names) assert.ok(sentence.includes(`{{${name}}}`), `${locale}'s ${key} names no ${name}`);
        assert.ok(!/\d/.test(sentence), `${locale}'s ${key} hardcodes a bound`);
      }
    }
  });

  // `tests/native/renameFailureCopy.test.tsx` proves the sentences differ
  // once a refusal reaches `serverErrorMessage`. Nothing there proves the
  // screen calls it, and no test can drive the control to find out (#523), so
  // the last link is read from source: a `catch` that rendered its own fallback
  // would collapse taken and rate-limited into one sentence with every other
  // test still green.
  test("the rename's catch renders what the server said", () => {
    const source = readFileSync(new URL("../../components/screens/ProfileScreen.tsx", import.meta.url), "utf8");
    assert.equal(renameCatchClauses(source).length, 1, "profile.tsx has no single try around rename(...)");
    assert.ok(catchRendersServer(source), "profile.tsx no longer routes a refused rename through serverErrorMessage");
  });

  test("a catch that only mentions serverErrorMessage in a comment or a string is a fallback", () => {
    const handler = (handled: string) => `async function save() {\n  try {\n    await rename(name);\n  } catch (e) {\n    ${handled}\n  }\n}`;
    assert.ok(catchRendersServer(handler('setError(serverErrorMessage(e, t("profile.renameFailed")));')));
    for (const decoy of [
      '// setError(serverErrorMessage(e))\n    setError(t("profile.renameFailed"));',
      'setError(t("profile.renameFailed")); /* setError(serverErrorMessage( */',
      'setError("setError(serverErrorMessage(e))");',
      "setError(fallback(serverErrorMessage));",
    ])
      assert.ok(!catchRendersServer(handler(decoy)), decoy);
    assert.ok(!catchRendersServer(`try { await other(); } catch (e) { setError(serverErrorMessage(e, "x")); }`), "a catch around another call");
  });
});
