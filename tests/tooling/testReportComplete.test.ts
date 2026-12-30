import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { failingTestIds } from "../../tools/ci/ciVerdict.ts";
import { nodeArgs } from "../../config/stryker.config.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")).scripts.test as string;

// The runner stops reading for a second while the last test writes until the pipe to it is full,
// whatever its size: a write is left queued or, once stdout blocks, waits on the runner. The
// failure's report then waits on stdout as the file's process exits.
const LAST_FAILS_UNREAD =
  'import { test } from "node:test";\n' +
  'import { spawn } from "node:child_process";\n' +
  'import { writeFileSync } from "node:fs";\n' +
  'import path from "node:path";\n' +
  'test("passes", () => {});\n' +
  'test("the planted last test fails", () => {\n' +
  '  spawn(process.execPath, ["-e", `setTimeout(() => process.kill(${process.ppid}, "SIGCONT"), 1000)`], { detached: true, stdio: "ignore" }).unref();\n' +
  '  process.kill(process.ppid, "SIGSTOP");\n' +
  "  for (let kib = 1; kib <= 16384; kib++) {\n" +
  "    const start = Date.now();\n" +
  '    process.stdout.write(`${"x".repeat(1023)}\\n`);\n' +
  "    if (process.stdout.writableLength > 0 || Date.now() - start > 500) {\n" +
  '      writeFileSync(path.join(import.meta.dirname, "filled"), String(kib));\n' +
  "      break;\n" +
  "    }\n" +
  "  }\n" +
  '  throw new Error("planted failure message");\n' +
  "});\n";

/** `npm test`'s own command over `files`. */
function npmTest(...files: string[]) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.MURLAN_TEST_RESULTS;
  return new Promise<{ code: unknown; out: string }>((resolve) =>
    execFile(process.execPath, [...script.split(" ").slice(1, -1), ...files], { cwd: repoRoot, env, timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
      resolve({ code: err ? err.code : 0, out: stdout + stderr })
    )
  );
}

test("npm test prints a file's last failing test by name and message, though it read the file's report late", { skip: process.platform === "win32" && "no SIGSTOP" }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "planted-report-"));
  try {
    const file = path.join(dir, "lastFailsUnread.test.mjs");
    writeFileSync(file, LAST_FAILS_UNREAD);
    const run = await npmTest(file);
    const tail = run.out.slice(-3000);
    assert.ok(existsSync(path.join(dir, "filled")), `the planted test never filled its pipe, so nothing could go unread\n${tail}`);
    assert.equal(run.code, 1, tail);
    assert.ok(run.out.includes("✖ the planted last test fails"), tail);
    assert.ok(run.out.includes("planted failure message"), tail);
    assert.ok(/ℹ tests 2\b/.test(run.out), tail);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The tap runner is the parent of each file's process, so a process of its own stands in for it.
const PIPING_PARENT =
  'const { spawn } = require("node:child_process");\n' +
  'spawn(process.execPath, process.argv.slice(1), { stdio: ["ignore", "pipe", "inherit"] }).stdout.pipe(process.stdout);\n';

test("a mutation run's test file writes its whole report, though it is read late", { skip: process.platform === "win32" && "no SIGSTOP" }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "planted-report-"));
  try {
    const file = path.join(dir, "lastFailsUnread.test.mjs");
    writeFileSync(file, LAST_FAILS_UNREAD);
    const hook = nodeArgs.indexOf("{{hookFile}}");
    const args = nodeArgs.filter((_, i) => i !== hook && i !== hook - 1).map((arg) => (arg === "{{testFile}}" ? file : arg));
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const out = await new Promise<string>((resolve) =>
      execFile(process.execPath, ["-e", PIPING_PARENT, "--", ...args], { env, timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }, (_, stdout) => resolve(stdout))
    );
    const tail = out.slice(-3000);
    assert.ok(existsSync(path.join(dir, "filled")), `the planted test never filled its pipe, so nothing could go unread\n${tail}`);
    assert.ok(tail.includes("planted failure message"), tail);
    assert.match(tail, /# tests 2\b/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("npm test prints a red file whole and a green one not at all, and still counts both", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "planted-report-"));
  try {
    const planted = (name: string, body: string) => {
      const file = path.join(dir, `${name}.test.mjs`);
      writeFileSync(file, `import { describe, test } from "node:test";\nconsole.log("${name} said");\n${body}`);
      return file;
    };
    const green = planted("green", 'test("green passes", () => {});\ntest("green skips", { skip: "why" }, () => {});\n');
    const red = planted("red", 'describe("group", () => {\n  test("red passes", () => {});\n  test("red fails", () => { throw new Error("planted"); });\n});\n');
    const run = await npmTest(green, red);
    assert.equal(run.code, 1, run.out);
    assert.doesNotMatch(run.out, /green (said|passes|skips)/);
    for (const shown of ["red said", "✔ red passes", "✖ red fails", "Error: planted"]) assert.ok(run.out.includes(shown), `${shown}\n${run.out}`);
    assert.ok(failingTestIds(run.out).some((id) => id.endsWith("red.test.mjs › red fails")), run.out);
    assert.match(run.out, /ℹ tests 4\b[^]*ℹ skipped 1\b/);
    assert.equal((await npmTest(green)).code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
