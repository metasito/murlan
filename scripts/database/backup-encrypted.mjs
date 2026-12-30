/**
 * Encrypted, checksummed custom-format dump, for off-host storage.
 *
 * `scripts/database/backup-db.mjs` stays the plain pre-deploy dump the runbook
 * restores from. This is the scheduled one that leaves the host: a dump
 * holds password hashes, emails and live sessions, so it is encrypted in
 * the pipe out of pg_dump — plaintext never exists as a file on this disk,
 * not even a .partial one a crash could leave behind — and refused outright
 * without a key. There is no plaintext fallback to fall into.
 *
 * Usage:  DATABASE_URL=… BACKUP_ENCRYPTION_KEY=… \
 *           node scripts/database/backup-encrypted.mjs [outfile.dump.enc]
 * Writes the dump plus `<outfile>.sha256` and `<outfile>.json` (manifest:
 * taken-at, bytes, sha256, HMAC — see backupOps.mjs). The sidecars land
 * first and the dump last, so a dump that exists has its manifest; a crash
 * before that leaves only .partial files, which the finally below removes
 * on every failure path it can reach. Verify: scripts/database/restore-verify.mjs.
 * Runbook: docs/operations/BACKEND-HARNESS.md § Backups.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  createReadStream,
  createWriteStream,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { encryptedDumpName } from "./backupNaming.mjs";
import {
  SEALED_TAG_OFFSET,
  childEnv,
  createSealingStream,
  dumpStreamRefusal,
  parseBackupKey,
  signManifest,
  withoutPassword,
} from "./backupOps.mjs";

class Refused extends Error {}

async function main() {
  if (!process.env.DATABASE_URL) throw new Refused("DATABASE_URL is not set. Nothing was written.");
  const key = parseBackupKey(process.env.BACKUP_ENCRYPTION_KEY);
  if (!key) {
    throw new Refused(
      "BACKUP_ENCRYPTION_KEY is not base64 for 32 bytes (generate: openssl rand -base64 32, store it outside the database and off this host). Nothing was written."
    );
  }

  // Stamped as the dump starts, not when it finishes: pg_dump's snapshot is
  // taken near the start, and the tombstone cutoff reads this stamp.
  const takenAt = new Date();
  const outfile = path.resolve(process.argv[2] ?? path.join("backups", encryptedDumpName(takenAt)));
  const partials = [`${outfile}.partial`, `${outfile}.sha256.partial`, `${outfile}.json.partial`];
  mkdirSync(path.dirname(outfile), { recursive: true });

  let landed = false;
  try {
    for (const partial of partials) rmSync(partial, { force: true });
    const target = withoutPassword(process.env.DATABASE_URL);
    const dump = spawn(
      "pg_dump",
      ["--format=custom", "--no-owner", "--no-privileges", target.url],
      { stdio: ["ignore", "pipe", "inherit"], env: childEnv(process.env, target.env) }
    );
    const exited = new Promise((resolve) => {
      dump.once("error", (error) => resolve({ error }));
      dump.once("close", (status) => resolve({ status }));
    });

    // Judge the plaintext as it passes: head bytes and total, no file.
    let head = Buffer.alloc(0);
    let plainBytes = 0;
    const tap = new Transform({
      transform(chunk, _encoding, done) {
        if (head.length < 5) head = Buffer.concat([head, chunk]).subarray(0, 5);
        plainBytes += chunk.length;
        done(null, chunk);
      },
    });

    const sealing = createSealingStream(key);
    const fd = openSync(partials[0], "wx", 0o600);
    try {
      writeSync(fd, sealing.header);
      const out = createWriteStream(null, { fd, autoClose: false });
      try {
        await pipeline(dump.stdout, tap, sealing.stream, out);
      } catch (err) {
        dump.kill();
        throw err;
      }
      const { error, status } = await exited;
      if (error?.code === "ENOENT") {
        const { postgres } = JSON.parse(readFileSync(new URL("../../deploy/runtime.json", import.meta.url), "utf8"));
        throw new Refused(
          `pg_dump is not on PATH. Install a Postgres ${postgres} client (deploy/runtime.json \`postgres\`). Nothing was written.`
        );
      }
      if (error || status !== 0) {
        throw new Refused(`pg_dump failed (${error?.message ?? `exit ${status}`}), and what it streamed was deleted.`);
      }
      const refusal = dumpStreamRefusal(head, plainBytes);
      if (refusal) throw new Refused(`Refusing this dump: ${refusal}. pg_dump reported success; do not trust it.`);
      // The tag is only known now; patch it into the header slot reserved
      // for it, then make the sealed bytes durable before naming them.
      writeSync(fd, sealing.authTag(), 0, sealing.authTag().length, SEALED_TAG_OFFSET);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }

    const bytes = statSync(partials[0]).size;
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(partials[0])) hash.update(chunk);
    const sha256 = hash.digest("hex");
    const manifest = signManifest(
      { format: "MURLANBK1", takenAt: takenAt.toISOString(), bytes, sha256 },
      key
    );
    writeFileSync(partials[1], `${sha256}  ${path.basename(outfile)}\n`, { mode: 0o600 });
    writeFileSync(partials[2], JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
    renameSync(partials[1], `${outfile}.sha256`);
    renameSync(partials[2], `${outfile}.json`);
    renameSync(partials[0], outfile);
    landed = true;
    console.log(`Wrote ${outfile} (${(bytes / 1024).toFixed(0)} KB encrypted, sha256 ${sha256.slice(0, 12)}…).`);
    console.log(
      "Move it off-host with its .sha256 and .json; verify: node scripts/database/restore-verify.mjs --dump <file> --scratch-url <scratch> --tombstones <ledger> --dry-run"
    );
  } finally {
    // Every failure path — refusal, pg_dump, disk — leaves no partial
    // behind. (A hard kill can still strand a .partial; it is sealed
    // ciphertext with a zeroed tag, and prune/operator can delete it.)
    if (!landed) for (const partial of partials) rmSync(partial, { force: true });
  }
}

main().catch((err) => {
  console.error(err instanceof Refused ? err.message : err);
  process.exitCode = 1;
});
