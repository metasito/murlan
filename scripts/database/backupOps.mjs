/**
 * The pure half of encrypted backup / restore-verify / tombstone replay:
 * everything that decides whether a dump is usable, where a restore may go,
 * and which deletions a restore must re-apply. No file or database I/O, so
 * tests/tooling/backupOps.test.ts can refuse each bad case by name. The
 * streaming cipher pair lives here too: plaintext exists only in a pipe
 * between pg_dump/pg_restore and the cipher, never as a file on disk.
 * Runbook: docs/operations/BACKEND-HARNESS.md § Backups.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const MAGIC = Buffer.from("MURLANBK1", "ascii");
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** magic | iv | tag; the tag slot is reserved up front and patched in once the stream ends. */
export const SEALED_HEADER_BYTES = MAGIC.length + IV_BYTES + TAG_BYTES;
export const SEALED_TAG_OFFSET = MAGIC.length + IV_BYTES;
/** A custom-format dump of even an empty schema is larger than this; below it, pg_dump wrote a stub. */
export const MIN_DUMP_BYTES = 512;

export function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** `BACKUP_ENCRYPTION_KEY`: base64 for exactly 32 bytes, or null. There is no plaintext fallback. */
export function parseBackupKey(raw) {
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

/**
 * Streaming AES-256-GCM sealing, same MURLANBK1 layout as encryptDump:
 * magic | iv | tag | ciphertext. The caller writes `header` (tag slot zeroed)
 * first, pipes plaintext through `stream` to the file, then patches
 * `authTag()` in at SEALED_TAG_OFFSET. Plaintext never touches disk, and a
 * file whose tag was never patched (crash mid-dump) fails authentication.
 */
export function createSealingStream(key) {
  const iv = randomBytes(IV_BYTES);
  const stream = createCipheriv("aes-256-gcm", key, iv);
  return {
    header: Buffer.concat([MAGIC, iv, Buffer.alloc(TAG_BYTES)]),
    stream,
    authTag: () => stream.getAuthTag(),
  };
}

/** The opening half: validates the header, then ciphertext piped through `stream` is plaintext. */
export function createOpeningStream(key, header) {
  if (!header || header.length < SEALED_HEADER_BYTES || !header.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("not a MURLANBK1 encrypted dump");
  }
  const iv = header.subarray(MAGIC.length, MAGIC.length + IV_BYTES);
  const tag = header.subarray(SEALED_TAG_OFFSET, SEALED_HEADER_BYTES);
  const stream = createDecipheriv("aes-256-gcm", key, iv);
  stream.setAuthTag(tag);
  return stream;
}

/** AES-256-GCM, self-describing: magic | iv | tag | ciphertext. Tampering fails the tag, not silently. */
export function encryptDump(plain, key) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

export function decryptDump(sealed, key) {
  if (sealed.length <= SEALED_HEADER_BYTES) {
    throw new Error("not a MURLANBK1 encrypted dump");
  }
  const decipher = createOpeningStream(key, sealed.subarray(0, SEALED_HEADER_BYTES));
  return Buffer.concat([decipher.update(sealed.subarray(SEALED_HEADER_BYTES)), decipher.final()]);
}

/**
 * The manifest beside a dump, authenticated. The checksum sidecar alone
 * proves nothing against anyone who can write both files — and the field an
 * attacker would move is `takenAt`, because the tombstone cutoff reads it:
 * a dump re-labelled newer than a deletion resurrects that account. So the
 * manifest carries an HMAC-SHA256 (key derived from the backup key under its
 * own label, never the encryption key itself) over every field the restore
 * trusts, and a restore refuses a manifest that is missing, unsigned, or
 * disagrees with the sealed bytes in hand.
 */
function manifestMac(fields, key) {
  const macKey = createHmac("sha256", key).update("MURLANBK1 manifest key").digest();
  const canonical = JSON.stringify([fields.format, fields.takenAt, fields.bytes, fields.sha256]);
  return createHmac("sha256", macKey).update(`MURLANBK1-manifest\n${canonical}`).digest("hex");
}

export function signManifest(fields, key) {
  const manifest = {
    format: fields.format,
    takenAt: fields.takenAt,
    bytes: fields.bytes,
    sha256: fields.sha256,
  };
  return { ...manifest, hmac: manifestMac(manifest, key) };
}

/** Why a manifest is refused, or null. `expected` is the sealed file actually in hand. */
export function manifestRefusal(manifest, key, expected, nowMs = Date.now()) {
  if (!manifest || typeof manifest !== "object") return "manifest is missing or not an object";
  if (manifest.format !== "MURLANBK1") return `manifest format ${JSON.stringify(manifest.format)} is not MURLANBK1`;
  if (!Number.isInteger(manifest.bytes) || manifest.bytes <= SEALED_HEADER_BYTES) {
    return "manifest bytes is not a plausible sealed-dump size";
  }
  if (!/^[0-9a-f]{64}$/.test(manifest.sha256 ?? "")) return "manifest sha256 is not a sha256";
  const takenAt = Date.parse(manifest.takenAt ?? "");
  if (!Number.isFinite(takenAt)) return "manifest takenAt is not a date";
  // A dump from the future would put every tombstone before its cutoff.
  // Five minutes of clock skew is the allowance; beyond it, refuse.
  if (takenAt > nowMs + 5 * 60_000) return `manifest takenAt ${manifest.takenAt} is in the future; refusing its tombstone cutoff`;
  if (!/^[0-9a-f]{64}$/.test(manifest.hmac ?? "")) return "manifest carries no HMAC; an unsigned manifest is not trusted";
  const wanted = Buffer.from(manifestMac(manifest, key), "hex");
  const given = Buffer.from(manifest.hmac, "hex");
  if (!timingSafeEqual(wanted, given)) return "manifest HMAC does not verify; it was not written by the backup key holder";
  if (expected && (manifest.sha256 !== expected.sha256 || manifest.bytes !== expected.bytes)) {
    return "manifest does not describe the sealed dump in hand (sha256/bytes differ)";
  }
  return null;
}

/**
 * Whether pg_dump's output is a dump at all: custom format starts `PGDMP`,
 * and an empty/stub file is refused even when pg_dump exited 0 — the failure
 * a runbook would otherwise trust (same refusal scripts/database/backup-db.mjs makes
 * for the plain dump). The stream form judges the head bytes and the total
 * a pipe saw, so the check needs no plaintext file to read back.
 */
export function dumpStreamRefusal(head, totalBytes) {
  if (!totalBytes) return "dump is empty";
  if (totalBytes < MIN_DUMP_BYTES) {
    return `dump is ${totalBytes} bytes, under the ${MIN_DUMP_BYTES}-byte floor for a real schema`;
  }
  if (!head || head.subarray(0, 5).toString("ascii") !== "PGDMP") {
    return "dump does not start with PGDMP; not a custom-format dump";
  }
  return null;
}

export function dumpRefusal(bytes) {
  return dumpStreamRefusal(bytes, bytes?.length ?? 0);
}

/**
 * The environment a pg_dump/pg_restore/psql child may see. The parent holds
 * BACKUP_ENCRYPTION_KEY, DATABASE_URL and whatever else the operator's shell
 * or service manager exported (session secrets, cloud credentials); a child
 * that inherits all of it hands every secret to a binary that needs none of
 * them — readable in /proc/<pid>/environ by the same user, and inherited
 * again by anything it spawns. So the child gets an allowlist: PATH to find
 * its own helpers, locale, TMPDIR, and the libpq TLS/timeout settings an
 * operator may legitimately set beside a URL. Deliberately absent: HOME (no
 * ~/.pgpass, no ~/.psqlrc — the password arrives explicitly or not at all)
 * and the libpq redirectors PGHOST/PGPORT/PGDATABASE/PGUSER/PGSERVICE/
 * PGOPTIONS, which would point the child at a different database than the
 * URL the caller already judged. `explicit` (the PGPASSWORD withoutPassword
 * extracted) is the only way in beyond the list.
 */
const CHILD_ENV_ALLOWED = [
  "PATH",
  "LANG",
  "LC_ALL",
  "TMPDIR",
  "PGSSLMODE",
  "PGSSLROOTCERT",
  "PGSSLCERT",
  "PGSSLKEY",
  "PGSSLCRL",
  "PGCONNECT_TIMEOUT",
];

export function childEnv(sourceEnv, explicit = {}) {
  const env = {};
  for (const name of CHILD_ENV_ALLOWED) {
    if (sourceEnv?.[name] !== undefined) env[name] = sourceEnv[name];
  }
  return { ...env, ...explicit };
}

/**
 * Why a restore pass is refused, or null: the sealed bytes a pass actually
 * read (the archive-read pass, then the pass fed to pg_restore --clean) must hash
 * to the manifest's sha256 — the hash that was HMAC-verified. Verifying one
 * read of the path and restoring a later read binds the verdict to whatever
 * the path names by then; a swapped artefact (an older dump, say, whose
 * accounts the tombstones then have to catch) must fail here by name, even
 * when it decrypts cleanly under the same key.
 */
export function artefactHashRefusal(expectedSha256, passSha256, phase) {
  if (passSha256 === expectedSha256) return null;
  return (
    `the sealed bytes fed to ${phase} hash to ${passSha256}, not the manifest's ${expectedSha256}; ` +
    "the artefact changed after it was verified — refusing, and any scratch it touched must be discarded, not served"
  );
}

/** The URL without its password, which any user of the machine reads in `ps`; libpq takes that from PGPASSWORD. */
export function withoutPassword(databaseUrl) {
  if (!URL.canParse(databaseUrl)) return { url: databaseUrl, env: {} };
  const url = new URL(databaseUrl);
  const password = url.searchParams.get("password") ?? decodeURIComponent(url.password);
  url.password = "";
  url.search = url.search.replace(/(?<=[?&])password=[^&]*&?/, "");
  return { url: url.toString(), env: password ? { PGPASSWORD: password } : {} };
}

/**
 * The scratch name must END in the marker: `murlan_verify_prod` and
 * `unverified` contain the word without naming themselves scratch, and a
 * --clean restore is not the place to be generous about that.
 */
const SCRATCH_NAME = /(^|_)(scratch|restore_verify|verify)$/i;

/**
 * Query parameters a scratch URL may carry. Everything else libpq reads can
 * redirect the connection away from the database the pathname names —
 * `?dbname=murlan`, `?host=prod`, `?service=…`, `?options=…` — which would
 * walk straight past the name check below, so it is refused by name.
 */
const SCRATCH_QUERY_ALLOWED = new Set(["sslmode", "connect_timeout", "application_name"]);

function databaseName(url) {
  const raw = url.pathname.replace(/^\//, "");
  if (!raw || raw.includes("/")) return null;
  try {
    const decoded = decodeURIComponent(raw);
    // %2F must not smuggle a path separator past the check above.
    return decoded.includes("/") ? null : decoded;
  } catch {
    return null;
  }
}

/** The database a URL actually connects to, query overrides included (for judging the source). */
function effectiveDatabase(url) {
  return url.searchParams.get("dbname") ?? databaseName(url);
}

function normalisedHost(url) {
  const host = (url.searchParams.get("host") ?? url.hostname).toLowerCase().replace(/\.$/, "");
  return ["localhost", "127.0.0.1", "::1"].includes(host) ? "localhost" : host;
}

function effectivePort(url) {
  return url.searchParams.get("port") ?? (url.port || "5432");
}

/**
 * Why a restore target is refused, or null. A verify restore writes with
 * --clean, so the target must name itself scratch, must not smuggle a
 * different database/host/port in through libpq query parameters, and must
 * not be the source database wearing another URL (default port and the
 * localhost spellings normalised before comparing).
 */
export function scratchRefusal(scratchUrl, sourceUrl) {
  if (!scratchUrl || !URL.canParse(scratchUrl)) return "--scratch-url is required and must be a URL";
  const scratch = new URL(scratchUrl);
  if (scratch.protocol !== "postgres:" && scratch.protocol !== "postgresql:") {
    return `--scratch-url scheme ${scratch.protocol} is not postgres`;
  }
  for (const name of scratch.searchParams.keys()) {
    if (!SCRATCH_QUERY_ALLOWED.has(name)) {
      return `--scratch-url query parameter "${name}" can redirect libpq away from the named scratch database; refusing it`;
    }
  }
  const dbName = databaseName(scratch);
  if (!dbName || !SCRATCH_NAME.test(dbName)) {
    return `scratch database "${dbName ?? scratch.pathname}" does not name itself …_scratch/…_restore_verify/…_verify; refusing to --clean into it`;
  }
  if (sourceUrl && URL.canParse(sourceUrl)) {
    const source = new URL(sourceUrl);
    if (
      normalisedHost(source) === normalisedHost(scratch) &&
      effectivePort(source) === effectivePort(scratch) &&
      effectiveDatabase(source) === dbName
    ) {
      return "scratch URL is the source database; a verify restore must never clean the thing it verifies";
    }
  }
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An ISO instant with its zone: a zone-less deletedAt is read in local time, and a cutoff in the wrong zone resurrects. */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/**
 * The deletion tombstone ledger: append-only JSONL held OUTSIDE the database
 * it protects, one `{"userId": "<uuid>", "deletedAt": "<ISO>"}` per deletion.
 * Malformed lines are errors, never skipped — a skipped line is an account a
 * restore resurrects.
 */
export function parseTombstones(text) {
  const entries = [];
  const errors = [];
  for (const [index, line] of text.split("\n").entries()) {
    if (!line.trim()) continue;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      errors.push(`line ${index + 1}: not JSON`);
      continue;
    }
    if (!UUID.test(parsed?.userId ?? "")) errors.push(`line ${index + 1}: userId is not a uuid`);
    else if (!ISO_INSTANT.test(parsed?.deletedAt ?? "") || !Number.isFinite(Date.parse(parsed.deletedAt))) {
      errors.push(`line ${index + 1}: deletedAt is not an ISO instant with a zone`);
    } else entries.push({ userId: parsed.userId.toLowerCase(), deletedAt: new Date(parsed.deletedAt).toISOString() });
  }
  return { entries, errors };
}

/**
 * Picks the `account_deletions` rows out of pg_restore's --data-only script, line by line, as ledger
 * lines for parseTombstones. Every table's COPY block is tracked to its end marker, which no value can
 * forge, so text a player stored cannot pose as a block of its own.
 */
export function copiedTombstones() {
  let table = null;
  let ledger = "";
  return {
    line(line) {
      if (table === null) table = /^COPY (\S+) \(.*\) FROM stdin;$/.exec(line)?.[1] ?? null;
      else if (line === "\\.") table = null;
      else if (table === "public.account_deletions") {
        const [userId, deletedAt] = line.split("\t");
        ledger += `${JSON.stringify({ userId, deletedAt: `${deletedAt?.replace(" ", "T")}Z` })}\n`;
      }
    },
    ledger: () => ledger,
  };
}

/**
 * Which tombstones a restore of a dump taken at `dumpTakenAt` must replay,
 * deduped per account keeping the latest. The cutoff is inclusive: takenAt
 * is stamped as the dump starts, pg_dump's snapshot lands a moment later,
 * and a deletion inside that window — or exactly on the stamp — may or may
 * not be in the dump. Replay is idempotent, resurrection is not, so the
 * boundary deletion replays. No dump time replays all; a dump time that is
 * not a date is an error, never a silent replay-all or replay-none.
 */
export function planTombstoneReplay(entries, dumpTakenAt) {
  let cutoff = null;
  if (dumpTakenAt !== null && dumpTakenAt !== undefined) {
    cutoff = Date.parse(dumpTakenAt);
    if (!Number.isFinite(cutoff)) throw new Error(`dump taken-at ${JSON.stringify(dumpTakenAt)} is not a date; refusing to guess the tombstone cutoff`);
  }
  const latest = new Map();
  for (const entry of entries) {
    if (cutoff !== null && Date.parse(entry.deletedAt) < cutoff) continue;
    const held = latest.get(entry.userId);
    if (!held || entry.deletedAt > held.deletedAt) latest.set(entry.userId, entry);
  }
  return [...latest.values()].sort((a, b) => a.deletedAt.localeCompare(b.deletedAt));
}

/**
 * The replay statements for one account, FK order mirroring
 * server/http/deleteAccount.ts (the authority — if it learns a table, this
 * list must too, and a missed FK fails the replay loudly rather than
 * resurrecting quietly). That includes the jsonb table a plain
 * table list misses: round_replays (sole-owned replays deleted, the seat
 * erased from shared ones, vacatedBy included, exactly as deleteUser does).
 * The uuid is validated before it is ever interpolated.
 */
export function tombstoneSql(userId) {
  if (!UUID.test(userId)) throw new Error(`refusing to build replay SQL for non-uuid ${userId}`);
  const id = `'${userId.toLowerCase()}'`;
  const replayNamed = `(seats @> jsonb_build_array(jsonb_build_object('userId', ${id}::text)) OR seats @> jsonb_build_array(jsonb_build_object('vacatedBy', ${id}::text)))`;
  return [
    `DELETE FROM friends WHERE user_id = ${id} OR friend_user_id = ${id}`,
    `DELETE FROM room_players WHERE user_id = ${id}`,
    `DELETE FROM active_games WHERE room_id IN (SELECT id FROM rooms WHERE host_user_id = ${id})`,
    `DELETE FROM room_players WHERE room_id IN (SELECT id FROM rooms WHERE host_user_id = ${id})`,
    `DELETE FROM rooms WHERE host_user_id = ${id}`,
    `UPDATE round_history SET opponents = (SELECT jsonb_agg(CASE WHEN opponent = to_jsonb(${id}::text) THEN '""'::jsonb ELSE opponent END ORDER BY position) FROM jsonb_array_elements(opponents) WITH ORDINALITY AS o(opponent, position)) WHERE opponents @> jsonb_build_array(${id}::text)`,
    `DELETE FROM round_replays WHERE ${replayNamed} AND NOT EXISTS (SELECT FROM jsonb_array_elements(seats) AS s(seat) WHERE seat->>'userId' <> ${id})`,
    `UPDATE round_replays SET seats = (SELECT coalesce(jsonb_agg(CASE WHEN seat->>'userId' = ${id} OR seat->>'vacatedBy' = ${id} THEN seat || '{"userId": null, "vacatedBy": null, "name": ""}'::jsonb ELSE seat END ORDER BY position), '[]'::jsonb) FROM jsonb_array_elements(seats) WITH ORDINALITY AS s(seat, position)) WHERE ${replayNamed}`,
    `DELETE FROM session WHERE sess->>'userId' = ${id}`,
    `DELETE FROM users WHERE id = ${id}`,
  ];
}
