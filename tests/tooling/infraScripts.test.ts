// The VM's scripts (infra/, docs/operations/OPERATIONS.md) run nowhere in CI: a syntax error or a script missing
// from the backup image would be found on the server, during a setup or a restore.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { promisify } from "node:util";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("the infra shell scripts parse", () => {
  for (const file of ["setup-vm.sh", "coolify-resources.sh", "install-backups.sh", "install-maintenance.sh", "backup/run.sh", "backup/restore-test.sh", "update-check.sh", "monitoring/secrets.sh"]) {
    execFileSync("bash", ["-n", path.join(root, "infra", file)]);
  }
});

// Under pipefail, `grep -q` stops at the first match and the writer dies of SIGPIPE: a match reads as a failure.
test("no infra script pipes into grep -q", () => {
  for (const file of ["setup-vm.sh", "coolify-resources.sh", "install-backups.sh", "install-maintenance.sh", "backup/run.sh", "backup/restore-test.sh", "update-check.sh", "monitoring/secrets.sh"]) {
    assert.doesNotMatch(read(`infra/${file}`), /\|\s*grep\s+-[a-zA-Z]*q/, file);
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
      for (const left of ["pings", "murlan_backup.prom"]) rmSync(path.join(dir, left), { force: true });
      const started = Math.floor(Date.now() / 1000);
      const { status, stderr } = spawnSync("sh", [path.join(root, "infra/backup/run.sh"), "backup"], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${dir}${path.delimiter}${process.env.PATH}`,
          MURLAN_WORKDIR: dir,
          MURLAN_METRICS: dir,
          BACKUP_BUCKET: "b",
          BACKUP_PING_URL: ping,
          DUMP_EXIT: String(dump),
          COPY_EXIT: String(copy),
        },
      });
      const pings = path.join(dir, "pings");
      const stamp = path.join(dir, "murlan_backup.prom");
      const stampedAt = existsSync(stamp) ? Number(/^murlan_backup_last_success_timestamp_seconds (\d+)\n$/.exec(readFileSync(stamp, "utf8"))?.[1]) : 0;
      assert.equal(stampedAt >= started, status === 0, "only a backup that reached the bucket is stamped");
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

test("the update check reports a waiting reboot and security updates, and stamps nothing when apt fails", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "update-check-"));
  const stamp = path.join(dir, "var/lib/murlan/metrics/murlan_updates.prom");
  try {
    mkdirSync(path.dirname(stamp), { recursive: true });
    mkdirSync(path.join(dir, "run"));
    mkdirSync(path.join(dir, "bin"));
    writeFileSync(path.join(dir, "bin/apt-get"), '#!/bin/sh\nprintf "%s\\n" "$PLAN"; exit "${APT_EXIT:-0}"\n', { mode: 0o755 });
    const run = (env: Record<string, string>) => {
      rmSync(stamp, { force: true });
      const { status } = spawnSync("bash", [path.join(root, "infra/update-check.sh")], {
        env: { ...process.env, PATH: `${path.join(dir, "bin")}${path.delimiter}${process.env.PATH}`, MURLAN_ROOT: dir, ...env },
      });
      return status === 0 ? readFileSync(stamp, "utf8") : null;
    };
    assert.match(run({ PLAN: "Inst vim (2 Debian:13/stable [amd64])" })!, /^murlan_reboot_required 0\nmurlan_security_updates_waiting 0\n/);
    writeFileSync(path.join(dir, "run/reboot-required"), "");
    assert.match(run({ PLAN: "Inst ssl (2 Debian-Security:13/stable-security [amd64])" })!, /^murlan_reboot_required 1\nmurlan_security_updates_waiting 1\n/);
    assert.equal(run({ PLAN: "", APT_EXIT: "100" }), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the weekly restore test never connects to the live database, and stamps only a backup that came back with accounts", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "restore-test-"));
  const put = (file: string, text: string, mode?: number) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text, { mode });
  };
  try {
    put("bin/docker", '#!/bin/sh\necho "$*" >>"$LOG"\ncase "$*" in "ps "*) echo live ;; inspect*) echo image ;; *pg_restore*) cat >/dev/null; exit "$RESTORE_EXIT" ;; *count*) echo "$USERS" ;; esac\n', 0o755);
    put("var/lib/murlan/metrics/.keep", "");
    const dump = "data/coolify/backups/databases/team-0/db/pg-dump-murlan-1.dmp";
    put(dump, "dump");
    const aged = (minutes: number) => utimesSync(path.join(dir, dump), new Date(), new Date(Date.now() - minutes * 60_000));
    const run = (users: string, restoreExit = "0") => {
      const log = path.join(dir, "log");
      rmSync(log, { force: true });
      const { status, stderr } = spawnSync("bash", [path.join(root, "infra/backup/restore-test.sh")], {
        encoding: "utf8",
        env: { ...process.env, PATH: `${path.join(dir, "bin")}${path.delimiter}${process.env.PATH}`, MURLAN_ROOT: dir, LOG: log, USERS: users, RESTORE_EXIT: restoreExit },
      });
      const stamp = Number(/^murlan_restore_test_passed_timestamp_seconds (\d+)\n$/.exec(readFileSync(path.join(dir, "var/lib/murlan/metrics/murlan_restore_test.prom"), "utf8"))?.[1]);
      assert.equal(stamp > 0, status === 0, "the stamp says what the run did");
      const calls = readFileSync(log, "utf8").trim().split("\n");
      assert.deepEqual(calls.filter((call) => /\blive\b/.test(call)), ["inspect -f {{.Image}} live"]);
      assert.equal(calls.at(-1), "network rm murlan-restore-test", "the throwaway database is left behind");
      return { ok: status === 0, stderr, calls };
    };
    aged(10);
    const local = run("3");
    assert.equal(local.ok, true, local.stderr);
    assert.match(local.stderr, /NOT TESTED: there is no off-server backup/);
    assert.equal(run("0").ok, false, "a dump with no accounts");
    assert.equal(run("3", "1").ok, false, "a dump pg_restore refuses");
    for (const minutes of [0, 2000]) {
      aged(minutes);
      assert.match(run("3").stderr, /no dump of murlan in the last day/, `a dump ${minutes} minutes old`);
    }

    aged(10);
    put("usr/local/sbin/murlan-db", "", 0o755);
    const both = run("3");
    assert.equal(both.ok, true, both.stderr);
    assert.doesNotMatch(both.stderr, /NOT TESTED/);
    const offsite = both.calls.find((call) => call.endsWith("murlan-backup restore"));
    assert.match(offsite ?? "", /--network murlan-restore-test --env-file \S+ -e DATABASE_URL=postgres:\/\/postgres:[0-9a-f]+@murlan-restore-test\/murlan /);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A stand-in for Coolify's API that remembers what it was told, so a second run can be judged.
function fakeCoolify() {
  const writes: string[] = [];
  const stored: Record<string, Record<string, any>[]> = { "/projects": [], "/databases": [], "/applications": [], "/services": [] };
  const envs: { key: string }[] = [];
  const backups: unknown[] = [];
  let proxy = "    command:\n      - '--entrypoints.http.address=:80'\n";
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      const route = req.url!.replace("/api/v1", "");
      const body = text ? JSON.parse(text) : {};
      const send = (value: unknown) => res.end(JSON.stringify(value));
      if (req.method !== "GET") writes.push(`${req.method} ${route}`);
      const [, kind, id, sub] = route.split("/");
      const list = stored[`/${kind}`];
      if (route === "/servers") return send([{ uuid: "srv" }]);
      if (sub === "proxy") {
        if (req.method === "PUT") proxy = body.configuration;
        return send({ configuration: proxy });
      }
      if (sub === "envs") {
        if (req.method === "POST") envs.push(body);
        return send(envs);
      }
      if (sub === "backups") {
        if (req.method === "POST") backups.push(body);
        return send(backups);
      }
      if (req.method === "POST" && !sub && list) {
        const made = { ...body, uuid: body.name, status: "exited", internal_db_url: `scheme://u:p@${body.name}/db` };
        list.push(made);
        return send(made);
      }
      if (req.method === "PATCH" && list) Object.assign(list.find((x) => x.uuid === id)!, body);
      if (route.endsWith("/start") && kind === "databases") list.find((x) => x.uuid === id)!.status = "running:healthy";
      send(id ? (list?.find((x) => x.uuid === id) ?? {}) : (list ?? {}));
    });
  });
  return { server, writes, envs, proxy: () => proxy };
}

test("coolify-resources.sh builds an empty Coolify, and a second run creates nothing", async () => {
  const { server, writes, envs, proxy } = fakeCoolify();
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const run = () =>
    promisify(execFile)("bash", [path.join(root, "infra", "coolify-resources.sh")], {
      env: {
        ...process.env,
        COOLIFY_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        COOLIFY_TOKEN: "t",
        DOMAIN: "play.example.com",
        IMAGE: "ghcr.io/x/y",
        TAG: "abc",
        TUNNEL_TOKEN: "tunnel",
        RESEND_API_KEY: "re_key",
        MAIL_FROM: "a@example.com",
      },
    });
  try {
    await run();
    const created = (from: number) => writes.slice(from).filter((w) => /^POST \/(projects|databases|applications|services)(\/|$)/.test(w) && !/(start|restart)$/.test(w));
    for (const made of ["projects", "databases/postgresql", "databases/redis", "databases/murlan-postgres/backups", "applications/dockerimage"]) {
      assert.ok(writes.includes(`POST /${made}`), made);
    }
    for (const key of ["DATABASE_URL", "REDIS_URL", "PUBLIC_HOST", "METRICS_TOKEN", "RESEND_API_KEY"]) assert.ok(envs.some((e) => e.key === key), key);
    assert.ok(writes.includes("POST /services"), "no tunnel service");
    const before = writes.length;
    await run();
    assert.deepEqual(created(before), []);
    assert.match(proxy(), /address=:80'\n      - '--entrypoints\.http\.forwardedHeaders\.trustedIPs=/);
    assert.equal(writes.filter((w) => w.endsWith("/proxy/configuration")).length, 1);
  } finally {
    server.close();
  }
});
