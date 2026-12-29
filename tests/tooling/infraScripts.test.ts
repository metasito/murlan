// The VM's scripts (infra/, docs/OPERATIONS.md) run nowhere in CI: a syntax error or a script missing
// from the backup image would be found on the server, during a setup or a restore.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("the infra shell scripts parse", () => {
  for (const file of ["setup-vm.sh", "coolify-resources.sh", "install-backups.sh", "backup/run.sh"]) {
    execFileSync("bash", ["-n", path.join(root, "infra", file)]);
  }
});

test("the backup image holds every file its scripts import", () => {
  const dockerfile = read("infra/backup/Dockerfile");
  const allowed = read("infra/backup/Dockerfile.dockerignore");
  for (const entry of ["scripts/backup-encrypted.mjs", "scripts/restore-verify.mjs"]) {
    const imported = [...read(entry).matchAll(/from "\.\/([^"]+)"/g)].map((m) => `scripts/${m[1]}`);
    for (const file of [entry, ...imported]) {
      assert.ok(dockerfile.includes(file), `${file} is not copied into the image`);
      assert.ok(allowed.includes(`!${file}`), `${file} is kept out of the build context`);
    }
  }
});
