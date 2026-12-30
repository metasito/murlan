// The VM's scripts (infra/, docs/operations/OPERATIONS.md) run nowhere in CI: a syntax error or a script missing
// from the backup image would be found on the server, during a setup or a restore.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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
  for (const entry of ["scripts/database/backup-encrypted.mjs", "scripts/database/restore-verify.mjs"]) {
    const imported = [...read(entry).matchAll(/from "\.\/([^"]+)"/g)].map((m) => `scripts/database/${m[1]}`);
    for (const file of [entry, ...imported]) {
      assert.ok(dockerfile.includes(file), `${file} is not copied into the image`);
      assert.ok(allowed.includes(`!${file}`), `${file} is kept out of the build context`);
    }
  }
});

test("a restore with no users is not promoted unless forced", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "restore-"));
  try {
    mkdirSync(path.join(dir, "scripts", "database"), { recursive: true });
    writeFileSync(path.join(dir, "scripts", "database", "restore-verify.mjs"), 'import { readFileSync, writeFileSync } from "node:fs"; writeFileSync("verified", process.argv.join(" ") + readFileSync("restore/tombstones.jsonl"));');
    writeFileSync(path.join(dir, "tombstones.jsonl"), "from-ledger\n");
    writeFileSync(path.join(dir, "rclone"), '#!/bin/sh\n[ "$1" != lsf ] || printf "murlan-1.dump.enc\\nmurlan-2.dump.enc\\n"\n', { mode: 0o755 });
    writeFileSync(path.join(dir, "psql"), '#!/bin/sh\ncase "$*" in *account_deletions*) echo from-live ;; *count*) echo "$USERS" ;; *RENAME*) echo renamed >>log ;; esac\n', { mode: 0o755 });
    const run = (users: string, ...args: string[]) => {
      rmSync(path.join(dir, "log"), { force: true });
      const { status } = spawnSync("sh", [path.join(root, "infra/backup/run.sh"), "restore", ...args], {
        env: {
          ...process.env,
          PATH: `${dir}${path.delimiter}${process.env.PATH}`,
          MURLAN_WORKDIR: dir,
          MURLAN_LEDGER: path.join(dir, "tombstones.jsonl"),
          BACKUP_BUCKET: "b",
          DATABASE_URL: "postgres://u:p@h/murlan",
          USERS: users,
        },
      });
      return { ok: status === 0, promoted: existsSync(path.join(dir, "log")) };
    };
    assert.deepEqual(run("0", "--promote"), { ok: false, promoted: false });
    assert.deepEqual(run("0", "--promote", "--force"), { ok: true, promoted: true });
    assert.deepEqual(run("3", "--promote"), { ok: true, promoted: true });

    // An older dump is restored with the deletions the ledger, the live database and the newest dump know of.
    assert.equal(run("3", "murlan-1.dump.enc").ok, true);
    const verified = readFileSync(path.join(dir, "verified"), "utf8");
    assert.match(verified, /--dump restore\/murlan-1\.dump\.enc .*--newest-dump restore\/murlan-2\.dump\.enc/);
    assert.match(verified, /from-ledger\n\nfrom-live\n$/);

    assert.equal(run("3", "murlan-1.dump.enc", "--skip-newest").ok, true);
    assert.doesNotMatch(readFileSync(path.join(dir, "verified"), "utf8"), /murlan-2/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a backup reports success or failure to the dead man's switch, and warns when there is none", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "backup-"));
  try {
    mkdirSync(path.join(dir, "scripts", "database"), { recursive: true });
    writeFileSync(path.join(dir, "scripts", "database", "backup-encrypted.mjs"), "process.exit(Number(process.env.DUMP_EXIT));");
    writeFileSync(path.join(dir, "rclone"), '#!/bin/sh\nexit "$COPY_EXIT"\n', { mode: 0o755 });
    writeFileSync(path.join(dir, "wget"), '#!/bin/sh\nfor url; do :; done\necho "$url" >>pings\n', { mode: 0o755 });
    const run = (dump: number, copy: number, ping: string) => {
      rmSync(path.join(dir, "pings"), { force: true });
      const { status, stderr } = spawnSync("sh", [path.join(root, "infra/backup/run.sh"), "backup"], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${dir}${path.delimiter}${process.env.PATH}`,
          MURLAN_WORKDIR: dir,
          BACKUP_BUCKET: "b",
          BACKUP_PING_URL: ping,
          DUMP_EXIT: String(dump),
          COPY_EXIT: String(copy),
        },
      });
      const pings = path.join(dir, "pings");
      return { status, warned: /WARNING: BACKUP_PING_URL/.test(stderr), pinged: existsSync(pings) ? readFileSync(pings, "utf8").trim() : null };
    };
    assert.deepEqual(run(0, 0, "https://hc.test/id"), { status: 0, warned: false, pinged: "https://hc.test/id" });
    assert.deepEqual(run(3, 0, "https://hc.test/id"), { status: 3, warned: false, pinged: "https://hc.test/id/fail" });
    assert.deepEqual(run(0, 4, "https://hc.test/id"), { status: 4, warned: false, pinged: "https://hc.test/id/fail" });
    assert.deepEqual(run(0, 0, ""), { status: 0, warned: true, pinged: null });
    assert.deepEqual(run(3, 0, ""), { status: 3, warned: true, pinged: null });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
