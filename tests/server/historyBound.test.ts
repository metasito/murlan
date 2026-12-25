// tests/server/historyBound.test.ts — round_history is pruned on every write, and the
// same bound has to govern the read.
//
// If the read limit were larger, the profile would list rows that the next
// game is about to delete — history that appears to vanish on its own. If it
// were smaller, rows deliberately kept would be invisible and the pruning
// would be doing work nobody benefits from. Neither shows up as an error, so
// the two are pinned to one constant here.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const source = readFileSync(path.join(repoRoot, "server", "game", "stats.ts"), "utf8");
const commit = readFileSync(path.join(repoRoot, "server", "game", "roundResults.ts"), "utf8");

describe("match history stays bounded", () => {
  test("both the prune and the read use it, and neither hardcodes a number", () => {
    const uses = source.match(/limit\(?\s*:?\s*MAX_HISTORY_ROWS_PER_USER/g) ?? [];
    assert.ok(
      uses.length >= 2,
      `expected the prune and the read to share the bound, found ${uses.length} use(s)`
    );
    const hardcoded = source.match(/limit\(?\s*:?\s*\d+/g) ?? [];
    assert.deepEqual(hardcoded, [], `a numeric limit bypasses the shared bound: ${hardcoded}`);
  });

  test("pruning happens in the same transaction as the insert that triggers it, to the same bound", () => {
    // A prune outside the transaction can interleave with a concurrent write
    // and delete a row that was just added for another game.
    const tx = commit.slice(commit.indexOf("tx.insert(roundHistory)"));
    const pruneAt = tx.indexOf("DELETE FROM ${roundHistory}");
    assert.ok(pruneAt > 0, "no prune found after the history insert");
    assert.match(tx.slice(0, pruneAt), /await tx\.execute\(sql`\s*$/, "the prune must run on the transaction handle, not the pool");
    const prune = tx.slice(pruneAt, tx.indexOf("`);", pruneAt));
    assert.match(prune, /> \$\{MAX_HISTORY_ROWS_PER_USER\}/, "the prune keeps the shared bound");
    assert.match(commit, /import \{ MAX_HISTORY_ROWS_PER_USER \} from "\.\/stats\.ts"/);
  });
});
