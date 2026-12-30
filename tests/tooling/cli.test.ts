import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { firstLine, gh, git, REPO } from "../../scripts/lib/cli.mjs";

const scratch = mkdtempSync(path.join(tmpdir(), "cli-"));

function stub(name: string, body: string): string {
  const file = path.join(scratch, `${name}-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(file, body);
  return file;
}

function withEnv<T>(name: string, value: string, run: () => T): T {
  process.env[name] = value;
  try {
    return run();
  } finally {
    delete process.env[name];
  }
}

describe("the test override", () => {
  test("MURLAN_TEST_GH_SCRIPT runs a node script in place of gh, with gh's arguments", () => {
    const out = withEnv("MURLAN_TEST_GH_SCRIPT", stub("gh", "console.log(JSON.stringify(process.argv.slice(2)));"), () =>
      gh(["issue", "view", "7"]),
    );
    assert.deepEqual(JSON.parse(out), ["issue", "view", "7"]);
  });

  test("every gh names the repository through GH_REPO, whatever the caller's environment or cwd says", () => {
    const out = withEnv("GH_REPO", "someone/else", () =>
      withEnv("MURLAN_TEST_GH_SCRIPT", stub("gh", "console.log(process.env.GH_REPO);"), () => gh(["api", "repos/{owner}/{repo}"], { cwd: tmpdir() })),
    );
    assert.equal(out.trim(), REPO);
    assert.equal(REPO, "metasito/murlan");
  });

  test("MURLAN_TEST_GIT_SCRIPT does the same for git, in the cwd it was handed", () => {
    const out = withEnv("MURLAN_TEST_GIT_SCRIPT", stub("git", "console.log(process.cwd() + '|' + process.argv.slice(2).join(' '));"), () =>
      git(scratch)(["rev-parse", "HEAD"]),
    );
    assert.equal(out.trim(), `${scratch}|rev-parse HEAD`);
  });

});

describe("one policy", () => {
  test("a payload past node's 1MB default is read whole, not an ENOBUFS throw", () => {
    const out = withEnv("MURLAN_TEST_GH_SCRIPT", stub("big", "process.stdout.write('x'.repeat(3 * 1024 * 1024));"), () => gh(["run", "view"]));
    assert.equal(out.length, 3 * 1024 * 1024);
  });

  test("stderr is captured on the error, never printed", () => {
    const script = stub("loud", "process.stderr.write('HTTP 502: bad gateway\\nmore\\n'); process.exit(4);");
    const err = withEnv("MURLAN_TEST_GH_SCRIPT", script, () => {
      try {
        gh(["pr", "view"]);
      } catch (e) {
        return e as { status: number; stderr: string };
      }
      return null;
    });
    assert.equal(err?.status, 4);
    assert.match(err?.stderr ?? "", /bad gateway/);
    assert.equal(firstLine(err), "HTTP 502: bad gateway");
  });

  test("a spent budget still times out, rather than reading as no timeout", () => {
    const slow = stub("slow", "setTimeout(() => {}, 5_000);");
    for (const timeout of [0, -5_000]) {
      const code = withEnv("MURLAN_TEST_GH_SCRIPT", slow, () => {
        try {
          gh(["run", "watch"], { timeout });
        } catch (e) {
          return (e as { code?: string }).code;
        }
        return "exited";
      });
      assert.equal(code, "ETIMEDOUT", `timeout ${timeout}`);
    }
  });

  test("firstLine falls back to the message when the tool said nothing", () => {
    assert.equal(firstLine(Object.assign(new Error("Command failed: gh x\nrest"), { stderr: "  \n" })), "Command failed: gh x");
    assert.equal(firstLine("plain"), "plain");
  });
});
