/**
 * Restore an encrypted dump into a scratch database and prove it: checksum,
 * authenticated manifest, decrypt, pg_restore, row counts, deletion-
 * tombstone replay, and a check that every replayed account is gone
 * (cannot log in, names no replay, sits in no error log) afterwards.
 * Timed, so the quarterly drill measures RTO instead of asserting it.
 *
 * Usage:  BACKUP_ENCRYPTION_KEY=… node scripts/database/restore-verify.mjs \
 *           --dump backups/murlan-….dump.enc \
 *           --scratch-url postgres://…/murlan_restore_verify \
 *           --tombstones tombstones.jsonl [--newest-dump backups/murlan-….dump.enc] [--dry-run]
 *
 * --newest-dump adds the deletions an older dump cannot know: the newest one's
 * account_deletions rows. --tombstones is required, dry run included: a restore verified without
 * the ledger is a restore that resurrects deleted accounts, and an empty
 * ledger file is how "no deletions" is said out loud. The manifest is
 * required and HMAC-verified for the same reason — its taken-at is the
 * tombstone cutoff. Plaintext exists only in pipes into pg_restore, never
 * as a file. --dry-run verifies checksum/manifest/decrypt/archive and prints
 * the plan; it writes to no database. The scratch database must name
 * itself scratch (backupOps.mjs refuses otherwise, query-parameter
 * redirects included) and must not be DATABASE_URL. A real restore for
 * production is the runbook's procedure, not this script pointed at prod.
 * Runbook: docs/operations/BACKEND-HARNESS.md § Backups.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, createReadStream, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  SEALED_HEADER_BYTES,
  artefactHashRefusal,
  childEnv,
  copiedTombstones,
  createOpeningStream,
  dumpStreamRefusal,
  manifestRefusal,
  parseBackupKey,
  parseTombstones,
  planTombstoneReplay,
  scratchRefusal,
  tombstoneSql,
  withoutPassword,
} from "./backupOps.mjs";

class Refused extends Error {}
const refuse = (message) => {
  throw new Refused(message);
};

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? null : args[at + 1] ?? null;
};

/**
 * One pass over the sealed file: hash the sealed bytes, decrypt in the
 * pipe, judge the plaintext head/total, and hand the plaintext to `sink`
 * (a pg_restore stdin, or a discard for the authentication pass). Resolves
 * only once the GCM tag has verified at end-of-stream — which is why the
 * authentication pass runs to completion BEFORE pg_restore is fed: a
 * restore must never commit bytes whose tag has not yet been checked.
 *
 * Every pass reads the same open fd, never the path again: renaming another
 * artefact over the path after the proof pass cannot redirect the restore
 * to bytes the manifest never described. Each pass returns the hash of the
 * sealed bytes it actually read, and the caller holds the archive-read and
 * --clean passes to the manifest's hash (artefactHashRefusal) — the one
 * gap an fd cannot close, in-place mutation of the same inode mid-restore,
 * is caught there and fails the verdict, scratch to be discarded.
 */
async function decryptPass(dumpFd, header, key, sink) {
  const hash = createHash("sha256");
  hash.update(header);
  let sealedBytes = header.length;
  let head = Buffer.alloc(0);
  let plainBytes = 0;
  const sealedTap = new Transform({
    transform(chunk, _encoding, done) {
      hash.update(chunk);
      sealedBytes += chunk.length;
      done(null, chunk);
    },
  });
  const plainTap = new Transform({
    transform(chunk, _encoding, done) {
      if (head.length < 5) head = Buffer.concat([head, chunk]).subarray(0, 5);
      plainBytes += chunk.length;
      done(null, chunk);
    },
  });
  await pipeline(
    createReadStream(null, { fd: dumpFd, start: SEALED_HEADER_BYTES, autoClose: false }),
    sealedTap,
    createOpeningStream(key, header),
    plainTap,
    sink
  );
  return { sha256: hash.digest("hex"), sealedBytes, head, plainBytes };
}

const discard = () =>
  new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });

/** Feed one decrypt pass into pg_restore's stdin, and its output to `onLine` when given. */
async function pgRestore(dumpFd, header, key, argv, env, onLine) {
  const child = spawn("pg_restore", argv, {
    stdio: ["pipe", onLine ? "pipe" : "inherit", "inherit"],
    env,
  });
  const exited = new Promise((resolve) => {
    child.once("error", (error) => resolve({ error }));
    child.once("close", (status) => resolve({ status }));
  });
  const lines = onLine && createInterface({ input: child.stdout }).on("line", onLine);
  const read = lines && once(lines, "close");
  let pass;
  try {
    pass = await decryptPass(dumpFd, header, key, child.stdin);
  } catch (err) {
    // pg_restore may have exited early and closed the pipe; its own error
    // is the useful one, so let it speak first.
    const { error, status } = await exited;
    if (error?.code === "ENOENT") {
      refuse("pg_restore is not on PATH. Install the Postgres client deploy/runtime.json names.");
    }
    if (status !== 0 && status !== null) refuse(`pg_restore ${argv[0]} failed (exit ${status}).`);
    throw err;
  }
  const { error, status } = await exited;
  if (error?.code === "ENOENT") {
    refuse("pg_restore is not on PATH. Install the Postgres client deploy/runtime.json names.");
  }
  if (error || status !== 0) refuse(`pg_restore ${argv[0]} failed (${error?.message ?? `exit ${status}`}).`);
  await read;
  return pass;
}

/** Proves the dump at `dumpPath` end to end, and reads the `account_deletions` rows it holds as ledger lines. */
async function openDump(dumpPath, key, env) {
  if (!existsSync(dumpPath)) refuse(`No dump at ${dumpPath}.`);
  const header = Buffer.alloc(SEALED_HEADER_BYTES);
  // Opened once and held for every pass (see decryptPass): the artefact
  // restored is the artefact verified, whatever the path names later. A
  // refusal exits the process, which closes it; the success paths close it
  // explicitly below.
  const fd = openSync(dumpPath, "r");
  if (readSync(fd, header, 0, SEALED_HEADER_BYTES, 0) < SEALED_HEADER_BYTES) {
    refuse("not a MURLANBK1 encrypted dump (shorter than its header)");
  }

  const checksumPath = `${dumpPath}.sha256`;
  if (!existsSync(checksumPath)) refuse(`No ${checksumPath}: an unchecksummed dump is not verified, it is hoped.`);
  const recorded = readFileSync(checksumPath, "utf8").trim().split(/\s+/)[0];

  const manifestPath = `${dumpPath}.json`;
  if (!existsSync(manifestPath)) {
    refuse(`No ${manifestPath}: without the authenticated manifest there is no trusted taken-at for the tombstone cutoff.`);
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch {
    refuse(`${manifestPath} is not JSON; refusing to guess a tombstone cutoff.`);
  }

  // Authentication pass: full decrypt to a discard sink. The GCM tag, the
  // sealed sha256 and the plaintext shape are all proven here, before any
  // byte reaches a database.
  let proof;
  try {
    proof = await decryptPass(fd, header, key, discard());
  } catch (err) {
    refuse(`Decrypt failed (${err.message}): wrong key or a tampered dump.`);
  }
  if (recorded !== proof.sha256) {
    refuse(`Checksum mismatch: file is ${proof.sha256}, sidecar says ${recorded}. Refusing to restore.`);
  }
  const manifestProblem = manifestRefusal(manifest, key, { sha256: proof.sha256, bytes: proof.sealedBytes });
  if (manifestProblem) refuse(`Refusing this dump: ${manifestProblem}.`);
  const dumpProblem = dumpStreamRefusal(proof.head, proof.plainBytes);
  if (dumpProblem) refuse(`Refusing this dump: ${dumpProblem}.`);

  // Not --list: it exits after the table of contents and breaks the pipe on any dump bigger than the pipe's buffers.
  const deletions = copiedTombstones();
  const readable = await pgRestore(fd, header, key, ["--data-only", "--file=-"], env, deletions.line);
  const readProblem = artefactHashRefusal(manifest.sha256, readable.sha256, "pg_restore --file");
  if (readProblem) refuse(`Refusing this dump: ${readProblem}.`);
  return { fd, header, manifest, plainBytes: proof.plainBytes, ledger: deletions.ledger() };
}

async function main() {
  const dumpPath = flag("--dump");
  const scratchUrl = flag("--scratch-url");
  const tombstonePath = flag("--tombstones");
  const newestPath = flag("--newest-dump");
  const dryRun = args.includes("--dry-run");
  if (!dumpPath) refuse("--dump <file.dump.enc> is required");
  if (!tombstonePath) {
    refuse(
      "--tombstones <ledger.jsonl> is required: a restore without the deletion ledger resurrects deleted accounts. " +
        "An empty file is how no deletions is stated."
    );
  }
  if (!existsSync(tombstonePath)) refuse(`No tombstone ledger at ${tombstonePath}; refusing to verify a restore without it.`);
  const refusal = scratchRefusal(scratchUrl, process.env.DATABASE_URL);
  if (refusal) refuse(refusal);
  const key = parseBackupKey(process.env.BACKUP_ENCRYPTION_KEY);
  if (!key) refuse("BACKUP_ENCRYPTION_KEY is not base64 for 32 bytes; cannot decrypt, and will not guess.");

  const startedAt = Date.now();
  const scratch = withoutPassword(scratchUrl);
  const env = childEnv(process.env, scratch.env);
  const { fd, header, manifest, plainBytes } = await openDump(dumpPath, key, env);
  let newestLedger = "";
  if (newestPath && newestPath !== dumpPath) {
    console.log(`restore-verify: reading the deletions since from the newest dump, ${newestPath}`);
    const newest = await openDump(newestPath, key, env).catch((err) =>
      refuse(`${newestPath}, asked only for the deletions since: ${err.message} To restore without it: murlan-db restore <dump> --skip-newest`)
    );
    closeSync(newest.fd);
    newestLedger = newest.ledger;
  }

  const { entries, errors } = parseTombstones(`${readFileSync(tombstonePath, "utf8")}\n${newestLedger}`);
  if (errors.length) refuse(`Tombstone ledger is malformed, refusing to skip lines:\n  ${errors.join("\n  ")}`);
  // A row's time is its transaction's start: one the dump did not see commit can be stamped before the dump.
  const cutoff = new Date(Date.parse(manifest.takenAt) - 5 * 60_000).toISOString();
  const replay = planTombstoneReplay(entries, cutoff);

  console.log(
    `restore-verify: checksum and manifest ok, decrypted ${(plainBytes / 1024).toFixed(0)} KB, archive readable, ` +
      `${replay.length} tombstone(s) to replay (dump taken ${manifest.takenAt})`
  );
  if (dryRun) {
    closeSync(fd);
    console.log(
      `restore-verify: dry run — would pg_restore --clean into ${new URL(scratchUrl).pathname.slice(1)} and replay ${replay.length} tombstone(s); no database written`
    );
    return;
  }

  // pg_restore reads the archive from stdin when no file is named; -j is
  // unavailable there (parallel restore needs a seekable file), and a
  // plaintext file is exactly what this script refuses to create. The
  // drill's RTO is measured on this path, so the number stays honest.
  const restored = await pgRestore(
    fd,
    header,
    key,
    ["--clean", "--if-exists", "--no-owner", "--no-privileges", "-d", scratch.url],
    env
  );
  closeSync(fd);
  // The binding that matters: the bytes pg_restore --clean actually consumed
  // are the bytes the manifest describes, or this verdict is a refusal and
  // the scratch database is tainted, however cleanly the restore ran.
  const restoredProblem = artefactHashRefusal(manifest.sha256, restored.sha256, "pg_restore --clean");
  if (restoredProblem) refuse(`Refusing this restore: ${restoredProblem}.`);

  const psql = (sql) => {
    // On stdin: a replay of some sixty accounts is longer than one argument may be.
    const run = spawnSync("psql", ["--no-psqlrc", scratch.url, "-v", "ON_ERROR_STOP=1", "-qAt", "-f", "-"], {
      input: sql,
      encoding: "utf8",
      env,
    });
    if (run.error || run.status !== 0) refuse(`psql failed on scratch: ${run.stderr || run.error?.message}`);
    return run.stdout.trim();
  };

  const counts = psql("SELECT (SELECT count(*) FROM users) || ' users, ' || (SELECT count(*) FROM session) || ' sessions'");
  console.log(`restore-verify: restored into scratch — ${counts}`);

  if (replay.length) {
    // A dump from before the table has none until the server migrates it.
    const recorded = psql("SELECT to_regclass('account_deletions') IS NOT NULL") === "t";
    const statements = replay.flatMap((entry) => [
      ...tombstoneSql(entry.userId),
      // Kept in the restored database too, for the next restore of a dump older than this one.
      ...(recorded
        ? [`INSERT INTO account_deletions (user_id, deleted_at) VALUES ('${entry.userId}', '${entry.deletedAt}') ON CONFLICT DO NOTHING`]
        : []),
    ]);
    psql(`BEGIN; ${statements.join("; ")}; COMMIT`);
    for (const entry of replay) {
      const left = psql(
        `SELECT (SELECT count(*) FROM users WHERE id = '${entry.userId}')` +
          ` + (SELECT count(*) FROM session WHERE sess->>'userId' = '${entry.userId}')` +
          ` + (SELECT count(*) FROM round_replays WHERE seats::text LIKE '%${entry.userId}%')`
      );
      if (left !== "0") {
        refuse(`Tombstone replay left account ${entry.userId} behind (${left} rows). Do not serve this restore.`);
      }
    }
    console.log(`restore-verify: replayed ${replay.length} tombstone(s); every replayed account is gone`);
  }
  console.log(`restore-verify: OK in ${((Date.now() - startedAt) / 1000).toFixed(1)}s (drill RTO evidence; target ≤ 1h)`);
}

main().catch((err) => {
  console.error(err instanceof Refused ? err.message : err);
  process.exitCode = 1;
});
