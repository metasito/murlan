// What reaches installed phones without a store (tools/release/appUpdate.mjs): each guard, then the real
// command with eas, npx, docker, gh and git answering from a script.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { groupsOf, recordedBuilds, refusals, servedCommit } from "../../tools/release/appUpdate.mjs";
import { PROTOCOL_VERSION } from "../../shared/protocol.ts";
import { loadWorkflow, needsOf, step, stepIndex } from "../helpers/workflow.ts";

const root = path.resolve(import.meta.dirname, "..", "..");
const TOOL = path.join(root, "tools/release/appUpdate.mjs");
const A = "a".repeat(40);
const B = "b".repeat(40);
const { GIT_DIR: _dir, GIT_INDEX_FILE: _index, GIT_WORK_TREE: _tree, ...env } = process.env;

const good = { gate: ["success"], source: "3", live: "3" as string | undefined, runtimes: { ios: A } as Record<string, string | undefined>, builds: { ios: [A] } as Record<string, string[]> };

test("an update that fits is let through, and each thing wrong or unknown refuses it", () => {
  assert.deepEqual(refusals(good), []);
  for (const [change, why] of [
    [{ gate: [] }, /CI gate is missing/],
    [{ gate: ["success", "in_progress"] }, /in_progress/],
    [{ live: "2" }, /release the server first/],
    [{ live: "4" }, /release the server first/],
    [{ live: undefined }, /could not be read/],
    [{ runtimes: {} }, /no platform/],
    [{ runtimes: { ios: undefined } }, /no fingerprint/],
    [{ runtimes: { ios: B } }, /no recorded store build/],
    [{ builds: {} }, /no recorded store build/],
    [{ runtimes: { ios: A, android: A } }, /^android: no recorded/],
  ] as const) {
    const found = refusals({ ...good, ...change } as typeof good);
    assert.equal(found.length, 1, JSON.stringify(change));
    assert.match(found[0], why);
  }
});

test("a server that does not name its commit is not guessed at", () => {
  assert.equal(servedCommit(`# TYPE murlan_build_info gauge\nmurlan_build_info{commit="${A}"} 1\n`), A);
  for (const text of ["", "unauthorized", 'murlan_build_info{commit="unknown"} 1']) assert.throws(() => servedCommit(text), /did not say/);
});

test("what EAS published must be what was checked", () => {
  const update = (platform: string, runtimeVersion: string, group = "g") => ({ platform, runtimeVersion, group });
  assert.deepEqual(groupsOf([update("ios", A, "g1"), update("android", B, "g2")], { ios: A, android: B }), ["g1", "g2"]);
  for (const updates of [[], [update("ios", B)], [update("ios", A), update("android", A)]]) assert.throws(() => groupsOf(updates, { ios: A }), /EAS published for/);
});

/** Runs the command in a folder of its own; returns whether it passed and every `eas` call it made. */
async function publish(command: "preview" | "production", { protocol = String(PROTOCOL_VERSION), fingerprint = A, tags = [A], domain = "game.murlanroyale.com", served = B as string | null } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "app-update-"));
  const bin = (name: string, body: string) => writeFileSync(path.join(dir, "bin", name), `#!${process.execPath}\nconst args = process.argv.slice(2).join(" ");\n${body}`, { mode: 0o755 });
  const server = createServer((_req, res) => res.end(served ? `murlan_build_info{commit="${served}"} 1\n` : "busy"));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    mkdirSync(path.join(dir, "bin"));
    writeFileSync(path.join(dir, "package.json"), "{}");
    writeFileSync(path.join(dir, "eas.json"), readFileSync(path.join(root, "eas.json")));
    bin("eas", `require("node:fs").appendFileSync("eas.log", args + "\\n");
console.log(JSON.stringify(args.startsWith("update ") ? [{ platform: "ios", runtimeVersion: "${fingerprint}", group: "g1" }] : []));`);
    bin("npx", `const fs = require("node:fs");
if (args.startsWith("expo-updates")) console.log(JSON.stringify({ runtimeVersion: "${fingerprint}" }));
else { fs.mkdirSync("dist"); fs.writeFileSync("dist/main.hbc", "x${domain}x"); fs.writeFileSync("dist/metadata.json", JSON.stringify({ fileMetadata: { ios: { bundle: "main.hbc" } } })); }`);
    bin("docker", `const Labels = { "org.opencontainers.image.revision": "${B}", "murlan.protocol-version": "${protocol}" };
if (!/murlan:(${command === "production" ? B : "live"}) /.test(args)) process.exit(1);
console.log(JSON.stringify(args.includes(".Image") ? { config: { Labels } } : { digest: "sha256:1" }));`);
    bin("gh.cjs", `console.log(JSON.stringify({ check_runs: [{ conclusion: "success" }] }));`);
    bin("git.cjs", `console.log(args.startsWith("ls-remote") ? ${JSON.stringify(tags.map((tag) => `${B}\trefs/tags/store-ios-${tag}`).join("\n"))} : "${B}");`);
    const output = path.join(dir, "output");
    const result = await new Promise<{ passed: boolean; stderr: string }>((done) =>
      execFile(process.execPath, [TOOL, command], {
        cwd: dir,
        env: {
          ...env,
          PATH: `${path.join(dir, "bin")}${path.delimiter}${env.PATH}`,
          MURLAN_TEST_GH_SCRIPT: path.join(dir, "bin/gh.cjs"),
          MURLAN_TEST_GIT_SCRIPT: path.join(dir, "bin/git.cjs"),
          PLATFORM: "ios",
          MESSAGE: "a fix; $(rm x)",
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: path.join(dir, "summary"),
          GROUPS_PUBLISHED: "g1",
          PUBLIC_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
          METRICS_TOKEN: "t",
        },
      }, (error, _stdout, stderr) => done({ passed: !error, stderr })),
    );
    const log = path.join(dir, "eas.log");
    const published = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((line) => line.startsWith("update")) : [];
    return { ...result, published, output: existsSync(output) ? readFileSync(output, "utf8") : "" };
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const NO_SHIMS = process.platform === "win32" && "the stand-ins on PATH are scripts Windows does not start";

test("preview gets the update, and production then gets that same one", { skip: NO_SHIMS }, async () => {
  const preview = await publish("preview");
  assert.ok(preview.passed, preview.stderr);
  assert.equal(preview.output, "groups=g1\n");
  assert.equal(preview.published.length, 1);
  assert.match(preview.published[0], /^update --channel preview .*--skip-bundler/);
  const production = await publish("production");
  assert.ok(production.passed, production.stderr);
  assert.deepEqual(production.published, ["update:republish --group g1 --destination-channel production --message a fix; $(rm x) --json --non-interactive"]);
});

for (const [name, command, state, why] of [
  ["another protocol", "preview", { protocol: "999" }, /release the server first/],
  ["another protocol since the preview", "production", { protocol: "999" }, /release the server first/],
  ["a server that does not say what it runs", "production", { served: null }, /did not say/],
  ["a server whose image is gone", "production", { served: A }, /docker/],
  ["no recorded build of this fingerprint", "preview", { tags: [B] }, /no recorded store build/],
  ["no recorded build at all", "production", { tags: [] }, /no recorded store build/],
  ["a bundle that names another server", "preview", { domain: "localhost" }, /does not name the server/],
] as const) {
  test(`${name} publishes nothing`, { skip: NO_SHIMS }, async () => {
    const { passed, published, stderr } = await publish(command, state as Parameters<typeof publish>[1]);
    assert.equal(passed, false);
    assert.match(stderr, why);
    assert.deepEqual(published, []);
  });
}

test("a Mac's upload is recorded by the fingerprint inside the app, once", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "app-record-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, env, encoding: "utf8", stdio: "pipe" }).trim();
  const record = (fingerprint: string) => {
    mkdirSync(path.join(dir, "M.app/EXUpdates.bundle"), { recursive: true });
    writeFileSync(path.join(dir, "M.app/EXUpdates.bundle/fingerprint"), fingerprint);
    return spawnSync(process.execPath, [TOOL, "record", "M.app", git("rev-parse", "HEAD")], { cwd: dir, env, encoding: "utf8" });
  };
  try {
    git("init", "-q", "-b", "main");
    git("commit", "-qm", "one", "--allow-empty");
    git("init", "-q", "--bare", "origin.git");
    git("remote", "add", "origin", path.join(dir, "origin.git"));
    assert.equal(record(A).status, 0);
    git("commit", "-qm", "two", "--allow-empty");
    assert.equal(record(A).status, 0, "a second build of the same native code");
    assert.deepEqual(recordedBuilds(git("ls-remote", "--tags", "origin")), [A]);
    assert.equal(record("").status, 1);
    git("remote", "set-url", "origin", path.join(dir, "gone.git"));
    assert.equal(record(B).status, 1, "a push that failed is told");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("app-update.yml reaches production only after preview and an approval", () => {
  const { production, preview } = loadWorkflow("app-update.yml").jobs;
  assert.deepEqual(needsOf(production), ["preview"]);
  assert.equal(production.if, undefined);
  assert.equal((production as { environment?: string }).environment, "production");
  const gate = step(production, "The owner approved this run");
  assert.match(String(gate.run), /offer\.mjs approved$/);
  assert.deepEqual([gate.if, gate["continue-on-error"]], [undefined, undefined]);
  assert.ok(stepIndex(production, "The owner approved this run") < stepIndex(production, "Check again, then give production what preview got"));
  assert.ok((preview.steps ?? []).every((s) => !/appUpdate\.mjs production/.test(s.run ?? "")));
});
