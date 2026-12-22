// scripts/postinstall.mjs: a production install finishes without the dev-only patch tool.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");

test("an install without dev dependencies skips the patches, and one with them applies them", () => {
  const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")) as { scripts: Record<string, string>; devDependencies: Record<string, string> };
  assert.equal(pkg.scripts.postinstall, "node scripts/postinstall.mjs");
  assert.ok(readdirSync(path.join(repoRoot, "patches")).length > 0);
  assert.ok("patch-package" in pkg.devDependencies, "absent, postinstall would skip the patches everywhere");
  const dir = mkdtempSync(path.join(tmpdir(), "murlan-postinstall-"));
  try {
    mkdirSync(path.join(dir, "scripts"));
    cpSync(path.join(repoRoot, "scripts", "postinstall.mjs"), path.join(dir, "scripts", "postinstall.mjs"));
    const install = () => spawnSync(process.execPath, ["scripts/postinstall.mjs"], { cwd: dir, encoding: "utf8" });
    const production = install();
    assert.equal(production.status, 0, production.stderr);
    assert.match(production.stdout, /not applied/);

    const tool = path.join(dir, "node_modules", "patch-package");
    mkdirSync(tool, { recursive: true });
    writeFileSync(path.join(tool, "package.json"), '{ "name": "patch-package", "version": "8.0.0" }');
    writeFileSync(path.join(tool, "index.js"), "process.exit(7);");
    assert.equal(install().status, 7, "a patch that no longer applies must fail the install");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
