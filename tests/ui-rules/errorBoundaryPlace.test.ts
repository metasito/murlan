import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { blankCommentsAndStrings, jsxTags } from "../helpers/sourceScan.ts";

// tests/native/errorBoundary.test.tsx builds the provider stack itself, which proves the fallback works
// in that shape but not that the app is in it. The ordering is a property of how
// context/AppProviders.tsx is written, so it is checked by reading it.
describe("context/AppProviders.tsx keeps the boundary inside SafeAreaProvider", () => {
  const tagsOf = (source: string) => jsxTags(blankCommentsAndStrings(source));
  const tags = tagsOf(readFileSync(path.join(import.meta.dirname, "..", "..", "context", "AppProviders.tsx"), "utf8"));
  const opens = (name: string, of = tags) => of.filter((t) => t.name === name && !t.isClose);
  const at = (name: string, isClose: boolean) => tags.findIndex((t) => t.name === name && t.isClose === isClose);

  test("mounts one of each", () => {
    assert.equal(opens("SafeAreaProvider").length, 1);
    assert.equal(opens("ErrorBoundary").length, 1);
  });

  test("opens SafeAreaProvider first and closes it last", () => {
    assert.ok(at("SafeAreaProvider", false) < at("ErrorBoundary", false));
    assert.ok(at("ErrorBoundary", true) < at("SafeAreaProvider", true));
  });

  test("counts no boundary that is commented out or quoted", () => {
    const decoys = tagsOf(["{/* <ErrorBoundary> */}", "// <ErrorBoundary>", 'const s = "<ErrorBoundary>";', "<ErrorBoundary>{children}</ErrorBoundary>"].join("\n"));
    assert.equal(opens("ErrorBoundary", decoys).length, 1);
  });
});
