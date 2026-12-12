// A Playwright trace snapshots the whole document at every action, in the page the recorder measures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("the web perf recorder runs every project with Playwright's trace and video off", () => {
  const out = execFileSync(
    process.execPath,
    [
      createRequire(import.meta.url).resolve("@playwright/test/cli"),
      "test",
      "--list",
      `--reporter=${path.join(repoRoot, "tests", "helpers", "projectUseReporter.mjs")}`,
      "-c",
      path.join(repoRoot, "tests", "e2e", "playwright.perf.config.ts"),
    ],
    { cwd: repoRoot, encoding: "utf8", env: { ...process.env, MURLAN_MAIL_SINK: path.join(tmpdir(), "perf-recorder-use-mail.jsonl") } },
  );
  const projects = JSON.parse(out.split("\n").find((line) => line.startsWith("[")) ?? "[]") as { name: string; use: Record<string, unknown> }[];
  assert.ok(projects.length > 0, "Playwright resolved no project from the perf config");
  const mode = (setting: unknown) => (typeof setting === "object" && setting !== null ? (setting as { mode?: string }).mode : setting);
  for (const { name, use } of projects) {
    assert.equal(mode(use.trace) ?? "off", "off", `${name} records with Playwright's trace on`);
    assert.equal(mode(use.video) ?? "off", "off", `${name} records with Playwright's video on`);
  }
});
