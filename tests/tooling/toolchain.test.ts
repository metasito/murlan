import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { marketplaces, missingPlugins, missingSkills, stampSkills, wantedPlugins } from "../../scripts/lib/claudeTools.mjs";
import { readStore, toolchainFindings } from "../../scripts/toolchain.mjs";

const wantedBrowsers = [{ name: "chromium", revision: "1248" }, { name: "chromium-headless-shell", revision: "1248" }, { name: "ffmpeg", revision: "1013" }];
const asPinned = { node: "26.1.0", wantNodeMajor: 26, wantedBrowsers, browserState: () => "present" as const, dockerUp: true };

test("a machine as pinned has nothing to report", () => {
  assert.deepEqual(toolchainFindings(asPinned), []);
});

test("another Node major is an error", () => {
  const [found] = toolchainFindings({ ...asPinned, node: "22.23.4" });
  assert.equal(found!.level, "error");
  assert.match(found!.text, /22\.23\.4.*pin 26/);
});

test("a browser build that is an alias of another is named, and one that is missing is an error", () => {
  const findings = toolchainFindings({
    ...asPinned,
    browserState: (dir) => (dir === "chromium-1248" ? { aliasOf: "chromium-1243" } : "missing"),
  });
  assert.deepEqual(findings.map((f) => f.level), ["warn", "error", "error"]);
  assert.match(findings[0]!.text, /chromium-1248 is an alias of chromium-1243/);
  assert.match(findings[2]!.text, /ffmpeg-1013/);
});

test("a docker daemon that does not answer is reported", () => {
  assert.match(toolchainFindings({ ...asPinned, dockerUp: false })[0]!.text, /docker daemon/);
});

test("a build that is a copy of another revision is named too", () => {
  const [found] = toolchainFindings({ ...asPinned, browserState: (dir) => (dir === "chromium-1248" ? { copyOf: "chromium-1243" } : "present") });
  assert.match(found!.text, /chromium-1248 is a copy of chromium-1243/);
});

test("a browsers list with a build missing from it is an error, not a pass", () => {
  const findings = toolchainFindings({ ...asPinned, wantedBrowsers: [] });
  assert.deepEqual(findings.map((f) => f.level), ["error", "error", "error"]);
  assert.match(findings[0]!.text, /lists no chromium build/);
});

test("a broken symlink among the sibling builds is a finding of its own, and the rest of the store is still compared", () => {
  const store = mkdtempSync(path.join(tmpdir(), "browser-store-"));
  try {
    for (const dir of ["chromium-1248", "chromium-1243"]) {
      mkdirSync(path.join(store, dir));
      writeFileSync(path.join(store, dir, "chrome"), "same bytes");
    }
    symlinkSync(path.join(store, "gone"), path.join(store, "chromium-1100"), "junction");
    const { browserState, unreadable } = readStore(store);
    const findings = toolchainFindings({ ...asPinned, browserState, unreadable });
    assert.ok(findings.some((f) => /chromium-1248 is a copy of chromium-1243/.test(f.text)), "the comparison stopped at the broken entry");
    assert.ok(findings.some((f) => f.level === "warn" && /chromium-1100 in the browser store cannot be read \(ENOENT\)/.test(f.text)), JSON.stringify(findings));
    assert.ok(!findings.some((f) => /check itself failed/.test(f.text)));
  } finally {
    rmSync(store, { recursive: true, force: true });
  }
});

test("the startup hook prints the toolchain beside the loop's status, and never fails the session", () => {
  const settings = JSON.parse(readFileSync(new URL("../../.claude/settings.json", import.meta.url), "utf8"));
  const startup = settings.hooks.SessionStart.find((h: { matcher: string }) => h.matcher === "startup").hooks as { args: string[] }[];
  const args = startup.map((h) => h.args.join(" "));
  assert.ok(args.some((a) => a.endsWith("loop-status.mjs --startup")));
  assert.ok(args.some((a) => a.endsWith("scripts/toolchain.mjs --inform")));
});

test("--inform exits 0 and says so when the check itself cannot run, as with no node_modules", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "toolchain-"));
  try {
    mkdirSync(path.join(dir, "scripts", "lib"), { recursive: true });
    mkdirSync(path.join(dir, "deploy"));
    cpSync(new URL("../../scripts/toolchain.mjs", import.meta.url), path.join(dir, "scripts", "toolchain.mjs"));
    cpSync(new URL("../../scripts/lib/entry.mjs", import.meta.url), path.join(dir, "scripts", "lib", "entry.mjs"));
    cpSync(new URL("../../scripts/lib/claudeTools.mjs", import.meta.url), path.join(dir, "scripts", "lib", "claudeTools.mjs"));
    cpSync(new URL("../../deploy/runtime.json", import.meta.url), path.join(dir, "deploy", "runtime.json"));
    const run = (...args: string[]) => spawnSync(process.execPath, [path.join(dir, "scripts", "toolchain.mjs"), ...args], { encoding: "utf8", cwd: dir, timeout: 30_000 });
    const informed = run("--inform");
    assert.equal(informed.status, 0, informed.stderr);
    assert.match(informed.stdout, /the toolchain check itself failed/);
    assert.equal(run().status, 1, "outside --inform a check that cannot run is red");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a plugin counts as installed for the whole machine or for this checkout, never for another folder", () => {
  const installed = { plugins: { "a@m": [{ scope: "user" }], "b@m": [{ scope: "project", projectPath: "/repo" }], "c@m": [{ scope: "project", projectPath: "/other" }] } };
  const missing = missingPlugins(["a@m", "b@m", "c@m", "d@m"], installed, "/repo");
  assert.deepEqual(missing, ["c@m", "d@m"]);
  assert.match(toolchainFindings({ ...asPinned, claudeMissing: missing })[0]!.text, /c@m, d@m.*npm run setup -- --claude/);
});

const repoRoot = path.resolve(import.meta.dirname, "../..");

test("a pinned skill counts as installed at the pinned hash, or in any version among the user's own", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "skills-"));
  const own = path.join(dir, "own");
  const here = path.join(dir, ".claude", "skills");
  const pin = (hash: string) =>
    writeFileSync(path.join(dir, "skills-lock.json"), JSON.stringify({ skills: { ours: { computedHash: hash }, theirs: { computedHash: "a" }, emptied: { computedHash: "a" } } }));
  try {
    for (const folder of [path.join(here, "ours"), path.join(here, "emptied"), path.join(own, "theirs")]) mkdirSync(folder, { recursive: true });
    for (const folder of [path.join(here, "ours"), path.join(own, "theirs")]) writeFileSync(path.join(folder, "SKILL.md"), "");
    pin("a");
    assert.deepEqual(missingSkills(dir, own), ["ours", "emptied"], "a copy of unknown version is not the pinned one");
    stampSkills(dir);
    assert.deepEqual(missingSkills(dir, own), ["emptied"]);
    pin("b");
    assert.deepEqual(missingSkills(dir, own), ["ours", "emptied"], "the pin moved on");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("every pinned skill names the commit and the hash its install is checked against", () => {
  const { skills } = JSON.parse(readFileSync(path.join(repoRoot, "skills-lock.json"), "utf8")) as { skills: Record<string, { commit?: string; computedHash?: string }> };
  assert.ok(Object.keys(skills).length > 0, "no skill is pinned");
  for (const [name, { commit, computedHash }] of Object.entries(skills)) {
    assert.match(commit ?? "", /^[0-9a-f]{40}$/, name);
    assert.match(computedHash ?? "", /^[0-9a-f]{64}$/, name);
  }
});

test("setup knows a marketplace for every plugin the settings turn on", () => {
  const known = marketplaces(repoRoot).map((repo) => repo.split("/")[1]);
  const wanted = wantedPlugins(repoRoot);
  assert.ok(wanted.length > 0, "the settings turn on no plugin");
  assert.deepEqual(wanted.filter((id) => !known.includes(id.split("@")[1]!)), []);
});
