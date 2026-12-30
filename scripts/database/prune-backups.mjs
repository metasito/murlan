/**
 * Deletes dumps older than a retention window — the backup scripts
 * themselves never prune, so nothing else does either. Both kinds:
 * the plain pre-deploy dumps `scripts/database/backup-db.mjs` writes and the
 * encrypted scheduled dumps `scripts/database/backup-encrypted.mjs` writes, the
 * latter with their .sha256/.json sidecars (orphan sidecars included).
 * See `docs/operations/DEPLOY-RUNBOOK.md` § Backups.
 *
 * Never deletes the most recent dump of either kind, however old it is:
 * a paused schedule or a retention window shorter than the gap since the
 * last successful backup must not leave zero dumps behind.
 *
 * Age is read from the filename's own timestamp, not the file's mtime — a
 * dump copied onto persistent storage after the fact would otherwise look
 * freshly made. The plan itself is backupNaming.mjs `prunePlan()`, where
 * the naming it parses lives.
 *
 * Usage:  node scripts/database/prune-backups.mjs [dir]
 *         npm run db:backup:prune
 * Retention window (days): BACKUP_RETENTION_DAYS, default 14.
 */
import { readdirSync, unlinkSync } from "node:fs";
import path from "node:path";
import { DUMP_NAME, ENCRYPTED_DUMP_NAME, prunePlan } from "./backupNaming.mjs";

const dir = path.resolve(process.argv[2] ?? "backups");

const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS ?? "14");
if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
  console.error(
    `BACKUP_RETENTION_DAYS must be a positive number, got ${JSON.stringify(
      process.env.BACKUP_RETENTION_DAYS
    )}. Nothing was pruned.`
  );
  process.exit(1);
}

let entries;
try {
  entries = readdirSync(dir);
} catch (err) {
  if (err.code === "ENOENT") {
    console.log(`${dir} does not exist yet — nothing to prune.`);
    process.exit(0);
  }
  throw err;
}

const plain = entries.filter((name) => DUMP_NAME.test(name)).sort();
const encrypted = entries.filter((name) => ENCRYPTED_DUMP_NAME.test(name)).sort();
if (plain.length === 0 && encrypted.length === 0) {
  // Orphan sidecars may still be prunable; fall through to the plan.
  if (!entries.some((name) => name.endsWith(".dump.enc.sha256") || name.endsWith(".dump.enc.json"))) {
    console.log(`No dumps in ${dir} — nothing to prune.`);
    process.exit(0);
  }
}

const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
const doomed = prunePlan(entries, cutoff);
for (const name of doomed) {
  unlinkSync(path.join(dir, name));
  console.log(`Deleted ${name} (past the ${retentionDays}-day retention window).`);
}

const kept = (dumps) =>
  dumps.length === 0
    ? "none"
    : `${dumps.filter((name) => !doomed.includes(name)).length} of ${dumps.length}, newest ${dumps.at(-1)} kept unconditionally`;
console.log(`Kept plain dumps in ${dir}: ${kept(plain)}. Encrypted: ${kept(encrypted)}.`);
