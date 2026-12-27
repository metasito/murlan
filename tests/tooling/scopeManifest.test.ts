// tests/tooling/scopeManifest.test.ts — a change names the areas it touches, and an identity change names its record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { areasOf, identityMoved, manifest } from "../../tools/ci/scopeManifest.mjs";

test("the areas a change touches are read from its files, riskiest first", () => {
  const areas = areasOf([
    "components/table/hand.tsx",
    "server/http/legalPages.ts",
    "shared/i18n.ts",
    "lib/game/turnSchedule.ts",
    "app.json",
    ".github/workflows/ci.yml",
    "locales/it.ts",
    "assets/images/home/front_bots.webp",
    "package.json",
    "docs/adr/0026-royale-identity-landscape-and-pacing.md",
    "tests/ui-rules/homeCardField.test.ts",
  ]);
  assert.deepEqual(areas, [
    "identity/platform config (app.json)",
    "server/",
    "shared/",
    "lib/game/",
    "workflows",
    "dependencies",
    "locales",
    "assets",
    "components/",
    "tests/",
    "docs/",
  ]);
});

test("a manifest of nothing refuses, so it cannot pass by not looking", () => {
  assert.throws(() => areasOf([]), /nothing changed/);
});

test("identity fields moving is told from the rest of app.json", () => {
  const before = JSON.stringify({ expo: { orientation: "default", ios: { bundleIdentifier: "a.b", supportsTablet: true }, android: { package: "a.b" } } });
  const after = JSON.stringify({ expo: { orientation: "landscape", ios: { bundleIdentifier: "c.d", supportsTablet: false }, android: { package: "c.d" } } });
  assert.deepEqual(identityMoved(before, after), ["orientation", "ios.bundleIdentifier", "ios.supportsTablet", "android.package"]);
  assert.deepEqual(identityMoved(before, before), []);
  assert.throws(() => identityMoved("not json", after), /app\.json/);
});

test("a file in no named area is still named, never silently unclassified", () => {
  assert.deepEqual(areasOf(["deploy/runtime.json"]), ["everything else (root config, deploy/, tooling dirs)"]);
  assert.deepEqual(areasOf(["metro.config.js", "server/app.ts"]), [
    "server/",
    "everything else (root config, deploy/, tooling dirs)",
  ]);
});

/** app.json text whose identity is `id`, everything else held still. */
const appJson = (id: string) =>
  JSON.stringify({
    expo: { orientation: "landscape", ios: { bundleIdentifier: id, supportsTablet: false }, android: { package: id } },
  });

/**
 * A git runner that answers from a script instead of a repository, and records
 * every call: `files` is the diff, `texts` answers `show <ref>:app.json` by
 * that whole argument, and `existing` is the set of `<ref>:<file>` a
 * `cat-file -e` finds — anything else it is asked for is a test bug.
 */
function fakeGit({
  files,
  texts = {},
  existing = new Set<string>(),
}: {
  files: string[];
  texts?: Record<string, string>;
  existing?: Set<string>;
}) {
  const calls: string[][] = [];
  const run = (args: string[]): string => {
    calls.push(args);
    if (args[0] === "diff") return files.join("\n");
    if (args[0] === "merge-base") return "fork\n";
    if (args[0] === "show" && args[1] in texts) return texts[args[1]];
    if (args[0] === "cat-file" && existing.has(args[2])) return "";
    throw new Error(`fake git was not scripted for: git ${args.join(" ")}`);
  };
  return { run, calls };
}

test("an identity change with no record under docs/adr/ in the change fails", () => {
  const { run } = fakeGit({
    files: ["app.json", "components/table/hand.tsx"],
    texts: { "fork:app.json": appJson("com.old.app"), "head:app.json": appJson("com.new.app") },
  });
  const { lines, ok } = manifest("base", "head", run);
  assert.equal(ok, false);
  assert.match(lines.join("\n"), /Identity fields moved: ios\.bundleIdentifier, android\.package/);
  assert.match(lines.join("\n"), /No record under docs\/adr\//);
});

test("an identity change recorded by an ADR in the same change passes", () => {
  const adr = "docs/adr/0027-a-new-identity.md";
  const { run } = fakeGit({
    files: ["app.json", adr],
    texts: { "fork:app.json": appJson("com.old.app"), "head:app.json": appJson("com.new.app") },
    existing: new Set([`head:${adr}`]),
  });
  const { lines, ok } = manifest("base", "head", run);
  assert.equal(ok, true);
  assert.match(lines.join("\n"), /Identity fields moved/);
  assert.doesNotMatch(lines.join("\n"), /No record/);
});

test("a deleted ADR is no record: the file must exist at the head, not merely be in the diff", () => {
  const adr = "docs/adr/0026-royale-identity-landscape-and-pacing.md";
  const { run } = fakeGit({
    files: ["app.json", adr],
    texts: { "fork:app.json": appJson("com.old.app"), "head:app.json": appJson("com.new.app") },
    // `existing` is empty: the ADR is in the diff because this change deletes it.
  });
  const { lines, ok } = manifest("base", "head", run);
  assert.equal(ok, false);
  assert.match(lines.join("\n"), /No record under docs\/adr\//);
});

test("identity is judged from the merge-base, so a base that moved on cannot mask the change", () => {
  // The base already carries the new identity; judged from the base nothing
  // moved, judged from the fork this change moved it and owes a record.
  const { run, calls } = fakeGit({
    files: ["app.json"],
    texts: {
      "fork:app.json": appJson("com.old.app"),
      "base:app.json": appJson("com.new.app"),
      "head:app.json": appJson("com.new.app"),
    },
  });
  const { ok } = manifest("base", "head", run);
  assert.equal(ok, false);
  assert.deepEqual(
    calls.filter(([verb]) => verb === "merge-base" || verb === "show"),
    [
      ["merge-base", "base", "head"],
      ["show", "fork:app.json"],
      ["show", "head:app.json"],
    ]
  );
});

test("app.json changing without an identity field moving owes no record", () => {
  const { run } = fakeGit({
    files: ["app.json"],
    texts: { "fork:app.json": appJson("com.same.app"), "head:app.json": appJson("com.same.app") },
  });
  assert.deepEqual(manifest("base", "head", run), {
    lines: ["Areas touched: identity/platform config (app.json)"],
    ok: true,
  });
});

test("an empty change refuses unless the caller allows it, and then says so", () => {
  const { run } = fakeGit({ files: [] });
  assert.throws(() => manifest("base", "head", run), /nothing changed/);
  assert.deepEqual(manifest("base", "head", run, { allowEmpty: true }), {
    lines: ["Areas touched: none (no file changed)"],
    ok: true,
  });
});
