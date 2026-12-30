import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parse } from "yaml";
import { fixableSevere, run } from "../../tools/ci/audit-gate.mjs";

const vuln = (severity: string, fixAvailable: unknown) => ({ severity, fixAvailable });
const report = (vulnerabilities: object) => JSON.stringify({ vulnerabilities });

test("a critical or high advisory with a non-major fix fails; a major fix does not", () => {
  const lines: string[] = [];
  const log = (l: string) => lines.push(l);
  assert.equal(run(() => report({ a: vuln("critical", { name: "a", isSemVerMajor: false }) }), log), 1);
  assert.equal(run(() => report({ b: vuln("high", true) }), log), 1);
  assert.equal(run(() => report({ c: vuln("high", { name: "c", isSemVerMajor: true }) }), log), 0);
  assert.equal(run(() => report({ d: vuln("moderate", { name: "d", isSemVerMajor: false }) }), log), 0);
  assert.equal(run(() => report({ e: vuln("high", false) }), log), 0);
});

test("output that is not an audit report fails rather than passing unseen", () => {
  assert.equal(run(() => "", () => {}), 1);
  assert.equal(run(() => "npm ERR! network", () => {}), 1);
  assert.equal(fixableSevere({}), null);
});

test("a dependent flagged only through a package with no non-major fix does not fail", () => {
  const major = { name: "expo", isSemVerMajor: true };
  const via = [{ source: 1, name: "forge" }];
  assert.equal(run(() => report({ forge: { ...vuln("high", major), via }, dep: { ...vuln("high", true), via: ["forge"] } }), () => {}), 0);
  assert.equal(run(() => report({ forge: { ...vuln("high", true), via }, dep: { ...vuln("high", true), via: ["forge"] } }), () => {}), 1);
});

test("a pull request fails only on a package its lockfile touches", async () => {
  const { touchedPackages } = await import("../../tools/ci/audit-gate.mjs");
  const lock = (packages: object) => JSON.stringify({ packages });
  const base = lock({ "": {}, "node_modules/forge": { version: "1.0.0" }, "node_modules/a/node_modules/b": { version: "1.0.0" } });
  const head = lock({ "": {}, "node_modules/forge": { version: "1.0.0" }, "node_modules/a/node_modules/b": { version: "1.1.0" }, "node_modules/c": { version: "2.0.0" } });
  const touched = touchedPackages(base, head);
  assert.deepEqual([...touched!].sort(), ["b", "c"]);
  assert.equal(touchedPackages("nope", head), null);
  const severe = report({ forge: vuln("high", true), b: vuln("high", true) });
  assert.equal(run(() => severe, () => {}, touched), 1);
  assert.equal(run(() => report({ forge: vuln("high", true) }), () => {}, touched), 0);
  assert.equal(run(() => report({ forge: vuln("high", true) }), () => {}, null), 1);
});

test("audit.yml audits main daily and a pull request that changes the lockfile, scoped to its diff, and ci.yml never does", async () => {
  const { loadWorkflow } = await import("../helpers/workflow.ts");
  const audit = loadWorkflow("audit.yml");
  const on = audit.on as { pull_request: { paths: string[] }; schedule: { cron: string }[] };
  assert.deepEqual(on.pull_request, { paths: ["package-lock.json"] });
  assert.match(on.schedule[0]!.cron, / \* \* \*$/);
  const steps = audit.jobs.audit!.steps!;
  assert.match(steps.at(-1)!.run!, /audit-gate\.mjs \$\{\{ github\.event_name == 'pull_request' && format\('--base \{0\}', github\.event\.pull_request\.base\.sha\)/);
  // Nothing in the job pushes; a persisted token in .git/config is a
  // credential left lying around for later steps.
  assert.match(readFileSync(new URL("../../.github/workflows/audit.yml", import.meta.url), "utf8"), /persist-credentials: false/);
  assert.doesNotMatch(readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"), /audit-gate/, "an advisory published today would stop a merge that did not cause it");
});

test("Dependabot updates main, groups patch/minor, leaves majors alone, and never moves what the Expo SDK pins", () => {
  const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
  type Update = { "package-ecosystem": string; "target-branch"?: string; groups: Record<string, { "update-types": string[] }>; ignore?: { "dependency-name": string; "update-types": string[] }[] };
  const { updates } = parse(read(".github/dependabot.yml")) as { updates: Update[] };
  assert.deepEqual(updates.map((u) => u["package-ecosystem"]), ["npm", "github-actions", "docker"]);
  for (const update of updates) {
    assert.equal(update["target-branch"], undefined, "a branch that goes away stops every update, silently");
    assert.deepEqual(Object.values(update.groups).map((g) => g["update-types"]), [["patch", "minor"]], "a major in the group arrives without its own reading");
    assert.ok(update.ignore!.some((i) => i["dependency-name"] === "*" && i["update-types"].includes("version-update:semver-major")), "a major is moved by hand");
  }
  const manifest = JSON.parse(read("package.json"));
  const expo = createRequire(import.meta.url)("expo/bundledNativeModules.json");
  const held = updates[0]!.ignore!.filter((i) => i["update-types"].length === 3).map((i) => new RegExp(`^${i["dependency-name"].replace("*", ".*")}$`));
  const loose = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter((name) => name in expo && !held.some((h) => h.test(name)));
  assert.deepEqual(loose, [], "the Expo SDK sets these versions; add them to dependabot.yml's ignore list");
});
