#!/bin/sh
# Entry point of the backup image (env: infra/backup/backup.env.example).
#   backup                      encrypted dump of DATABASE_URL, copied to the bucket
#   list                        the dumps in the bucket, oldest first
#   restore [dump] [--promote] [--force] [--skip-newest]
#                               newest dump (or the named one) into <db>_restore_verify, verified,
#                               deletions replayed; --promote swaps it in as <db>, keeping the old one.
#                               A dump with no users is not promoted without --force. --skip-newest is for
#                               a damaged newest dump: the deletions only it knows of are not replayed.
set -eu
cd "${MURLAN_WORKDIR:-/w}" # overridden by the test only
ledger="${MURLAN_LEDGER:-/ledger/tombstones.jsonl}"
export RCLONE_CONFIG_BACKUP_TYPE=s3 RCLONE_CONFIG_BACKUP_PROVIDER=Other
remote="backup:${BACKUP_BUCKET:?}/postgres/"

case "${1:-backup}" in
backup)
  ping_url=${BACKUP_PING_URL:-}
  [ -n "$ping_url" ] || echo "WARNING: BACKUP_PING_URL is empty: nobody is told when backups fail or stop" >&2
  if node scripts/database/backup-encrypted.mjs && rclone copy backups "$remote" --s3-no-check-bucket; then
    # Read by node-exporter; renamed into place so that it never reads half a file.
    stamp="${MURLAN_METRICS:-/metrics}/murlan_backup.prom"
    { echo "murlan_backup_last_success_timestamp_seconds $(date +%s)" >"$stamp.tmp" && mv "$stamp.tmp" "$stamp"; } ||
      echo "WARNING: $stamp was not written: the backup is safe, but monitoring will say it is late" >&2
    [ -z "$ping_url" ] || wget -q -O /dev/null "$ping_url"
  else
    status=$?
    [ -z "$ping_url" ] || wget -q -O /dev/null "${ping_url%/}/fail" || true
    exit "$status"
  fi
  ;;
list)
  rclone lsf "$remote" --include '*.dump.enc' | sort
  ;;
restore)
  shift
  dump=""
  promote=""
  force=""
  skip_newest=""
  for arg in "$@"; do
    case "$arg" in
    --promote) promote=1 ;;
    --force) force=1 ;;
    --skip-newest) skip_newest=1 ;;
    *) dump=$arg ;;
    esac
  done
  # Names carry the dump's UTC time, so the last in order is the newest.
  newest=$(rclone lsf "$remote" --include '*.dump.enc' | sort | tail -n 1)
  [ -n "$dump" ] || dump=$newest
  [ -n "$dump" ] || { echo "no dump in $remote" >&2; exit 1; }
  [ -f "$ledger" ] || {
    echo "no /etc/murlan/tombstones.jsonl: create it, empty if no account was deleted since the dump" >&2
    exit 1
  }
  if [ -n "$skip_newest" ]; then
    echo "WARNING: $newest is not read: accounts deleted since $dump come back unless the live database or /etc/murlan/tombstones.jsonl names them" >&2
    newest=$dump
  fi
  mkdir -p restore
  rclone copy "$remote" restore --include "$dump*" --include "$newest*"
  # The live database, while it still answers, knows of deletions later than any dump.
  { cat "$ledger"; echo; } >restore/tombstones.jsonl
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -Atc "SELECT json_build_object('userId', user_id, 'deletedAt', to_char(deleted_at, 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')) FROM account_deletions" \
    >>restore/tombstones.jsonl ||
    echo "WARNING: the live database does not answer: accounts deleted since $newest come back unless they are in /etc/murlan/tombstones.jsonl" >&2

  live=$(node -p 'new URL(process.env.DATABASE_URL).pathname.slice(1)')
  scratch="${live}_restore_verify"
  url_of() { node -p 'const u = new URL(process.env.DATABASE_URL); u.pathname = "/" + process.argv[1]; u.href' "$1"; }
  admin=$(url_of postgres)
  psql "$admin" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$scratch\"" -c "CREATE DATABASE \"$scratch\""
  node scripts/database/restore-verify.mjs --dump "restore/$dump" --scratch-url "$(url_of "$scratch")" \
    --tombstones restore/tombstones.jsonl --newest-dump "restore/$newest"

  [ -n "$promote" ] || { echo "Restored and verified in $scratch. $live was not touched."; exit 0; }
  # An empty new database's own dump is the newest one right after a rebuild.
  users=$(psql "$(url_of "$scratch")" -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM users")
  [ "$users" != 0 ] || [ -n "$force" ] || {
    echo "$dump holds no users: not promoted. Name another dump (murlan-db list), or add --force." >&2
    exit 1
  }
  # Renaming fails while anything is connected, so the app has to be stopped first. Nothing is dropped.
  kept="${live}_before_$(date -u +%Y%m%d%H%M%S)"
  psql "$admin" -v ON_ERROR_STOP=1 --single-transaction \
    -c "ALTER DATABASE \"$live\" RENAME TO \"$kept\"" -c "ALTER DATABASE \"$scratch\" RENAME TO \"$live\""
  echo "Promoted. The previous database is kept as $kept; drop it once the game is checked."
  ;;
*)
  echo "usage: backup | list | restore [dump-name] [--promote] [--force] [--skip-newest]" >&2
  exit 2
  ;;
esac
