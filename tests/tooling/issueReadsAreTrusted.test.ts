import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { readIssue } from "../../tools/agent/tracker.mjs";

const docs = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? docs(path.join(dir, e.name)) : e.name.endsWith(".md") ? [path.join(dir, e.name)] : [],
  );

/** A read of an issue's or pull request's thread by anything but rule 25's read, which drops outsiders' words. */
const RAW_READ = /\bgh (?:issue|pr) view\b[^\n`]*comments|\bgh api graphql\b|\bgh api (?![^\n`]*(?:-X|--method) ?(?:POST|PATCH|DELETE))[^\n`]*\/(?:comments|reviews)\b/g;
const rawReads = (text: string) => text.replace(/\\\r?\n\s*/g, " ").match(RAW_READ) ?? [];

test("rule 25 names the read that keeps only trusted authors' comments", () => {
  assert.ok(readFileSync("docs/agents/RULES.md", "utf8").includes(readIssue("<n>")));
});

test("no agent document reads a thread any other way", () => {
  const files = ["docs/agents", ".claude"].flatMap(docs);
  assert.ok(files.length > 10, `only ${files.length} documents read`);
  assert.deepEqual(files.flatMap((f) => rawReads(readFileSync(f, "utf8")).map((r) => `${f}: ${r}`)), []);
});

test("the scan sees a raw read, wrapped or not, and neither a write nor rule 25's", () => {
  for (const raw of ["gh issue view 5 --comments", "gh pr view 5 \\\n  --json body,comments", "gh api repos/{owner}/{repo}/issues/5/comments --jq '.[].body'", "gh api graphql -f query=x"])
    assert.equal(rawReads(raw).length, 1, raw);
  for (const ok of [readIssue(5), "gh api -X POST repos/o/r/issues/5/comments -F body=@f", "gh pr view 5 --json state"]) assert.equal(rawReads(ok).length, 0, ok);
});
