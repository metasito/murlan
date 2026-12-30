// tests/tooling/rulesAreSingleSourced.test.ts
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RULES = "docs/agents/RULES.md";
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// Files that instruct an agent. Each may point at a rule; none may restate one.
const INSTRUCTION_FILES = [
  "CLAUDE.md",
  ...[".claude/commands", "docs/agents"].flatMap((dir) =>
    readdirSync(path.join(repoRoot, dir))
      .filter((name) => name.endsWith(".md"))
      .map((name) => `${dir}/${name}`)
      .filter((file) => file !== RULES),
  ),
];

function read(file: string): string {
  const at = path.join(repoRoot, file);
  return existsSync(at) ? readFileSync(at, "utf8") : "";
}

describe("every agent rule is written down exactly once", () => {
  test("the ruleset exists and is short enough to be read", () => {
    const body = read(RULES);
    assert.ok(body.length > 0, `${RULES} is missing`);
    const lines = body.split("\n").length;
    assert.ok(lines < 120, `${RULES} is ${lines} lines; a ruleset nobody finishes is not enforced (docs/adr/0019: free a line, do not raise the cap)`);
  });

  test("rules are numbered 1..N with no gap, a retired one kept as a placeholder", () => {
    const numbers = [...read(RULES).matchAll(/^(\d+)\.\s+(?:\*\*|\*\(retired\)\*\s*$)/gm)].map((m) => Number(m[1]));
    assert.ok(numbers.length > 0, "no numbered rule found; the pattern has drifted");
    assert.ok(numbers.length >= 46, `${numbers.length} rules: a rule is retired in place, never deleted`);
    assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
  });


  // The floor for both tests below: a path that no longer resolves reads as an
  // empty file, which is clean under every assertion here. Without this, moving
  // one of these files takes it out of the guard silently.
  test("every instruction file is still where the list says", () => {
    assert.ok(INSTRUCTION_FILES.length >= 7, `only ${INSTRUCTION_FILES.length} instruction files found`);
    const gone = INSTRUCTION_FILES.filter((f) => !existsSync(path.join(repoRoot, f)));
    assert.deepEqual(gone, [], `listed but missing: ${gone.join(", ")}`);
  });

  test("instruction files point at the ruleset rather than repeating it", () => {
    // `RULES`, not the bare basename: `docs/product/GAME-RULES.md` is the game's rules spec,
    // and matching it would pass a file that never names the agent ruleset.
    const silent = INSTRUCTION_FILES.filter((f) => !read(f).includes(RULES));
    assert.deepEqual(silent, [], `${silent.join(", ")} never mentions ${RULES}`);
  });
});

// docs/engineering/ARCHITECTURE.md and the three CLAUDE.md files both state the repo's invariants.
// ARCHITECTURE.md's job is what talks to what; an invariant lives with the code it
// binds. A phrase below is a CLAUDE.md invariant — finding it a second time in
// ARCHITECTURE.md means the two copies can drift, and the file nobody reloads every
// session (ARCHITECTURE.md, unlike CLAUDE.md) is the one that goes quietly wrong.
const FOUR_WAY_FILES = ["CLAUDE.md", "components/CLAUDE.md", "server/CLAUDE.md", "docs/MAP.md", "docs/engineering/ARCHITECTURE.md", "docs/engineering/ARCHITECTURE-ONLINE.md"];

// A copied sentence can pick up formatting that changes nothing it says: rewrapped
// onto a new line, re-marked-up with different backticks or bold, split by a
// blockquote or list marker, or re-punctuated with a hyphen standing in for a space.
// None of that carries meaning for this comparison, so it is stripped before
// whitespace collapses (order matters — a removed "> " or "- " leaves extra spaces the
// collapse must still clean up). This catches a copy, never a paraphrase; both sides of
// a match go through it, so it must run on the phrase too, not just the file text.
function normalizeForDupCheck(text: string): string {
  return text
    .replace(/`/g, " ")
    .replace(/\*\*/g, " ")
    .replace(/^[ \t]*>+[ \t]*/gm, " ")
    .replace(/^[ \t]*(?:[-*]|\d+\.)[ \t]+/gm, " ")
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const ARCHITECTURE_DUP_PHRASES: [string, string][] = [
  ["the hook-before-null-guard order", "every hook runs before `if (!gamestate)`"],
  ["autoMove.ts is the sole bot-move chooser", "chooses a bot's move"],
  ["a winner travels as an engine player id", "every client can map at every moment `game:round_over` can arrive"],
  ["ticket auth closes the bare handshake.auth.userId vector", "handshake.auth.userid"],
  ["locales/en.ts, it.ts and sq.ts are Record<keyof typeof en, string>", "record<keyof typeof en, string>"],
  [
    "server authority: validates every move, broadcasts sanitized state",
    "validates every move and broadcasts sanitized state",
  ],
  ["the session table's createTableIfMissing: false", "createtableifmissing: false"],
];

describe("docs/engineering/ARCHITECTURE.md does not restate a CLAUDE.md invariant", () => {
  for (const [name, phrase] of ARCHITECTURE_DUP_PHRASES) {
    test(`"${name}" is stated in exactly one of ${FOUR_WAY_FILES.join(", ")}`, () => {
      const needle = normalizeForDupCheck(phrase);
      const hits = FOUR_WAY_FILES.filter((f) => normalizeForDupCheck(read(f)).includes(needle));
      assert.equal(
        hits.length,
        1,
        `"${name}" is stated in ${hits.length === 0 ? "none of them" : hits.join(" and ")}; ` +
          `it must live in exactly one — the CLAUDE.md file that owns the rule, never also in ` +
          `docs/engineering/ARCHITECTURE.md, which describes what talks to what.`
      );
    });
  }
});
