#!/bin/sh
# Entry point of the backup image (env: infra/backup/backup.env.example).
#   backup                      encrypted dump of DATABASE_URL, copied to the bucket
#   restore [dump] [--promote]  newest dump (or the named one) into <db>_restore_verify, verified,
#                               deletions replayed; --promote swaps it in as <db>, keeping the old one
set -eu
cd /w
export RCLONE_CONFIG_BACKUP_TYPE=s3 RCLONE_CONFIG_BACKUP_PROVIDER=Other
remote="backup:${BACKUP_BUCKET:?}/postgres/"

case "${1:-backup}" in
backup)
  node scripts/backup-encrypted.mjs
  rclone copy backups "$remote" --s3-no-check-bucket
  [ -z "${BACKUP_PING_URL:-}" ] || wget -q -O /dev/null "$BACKUP_PING_URL"
  ;;
restore)
  shift
  dump=""
  promote=""
  for arg in "$@"; do
    case "$arg" in
    --promote) promote=1 ;;
    *) dump=$arg ;;
    esac
  done
  # Names carry the dump's UTC time, so the last in order is the newest.
  [ -n "$dump" ] || dump=$(rclone lsf "$remote" --include '*.dump.enc' | sort | tail -n 1)
  [ -n "$dump" ] || { echo "no dump in $remote" >&2; exit 1; }
  [ -f /ledger/tombstones.jsonl ] || {
    echo "no /etc/murlan/tombstones.jsonl: create it, empty if no account was deleted since the dump" >&2
    exit 1
  }
  mkdir -p restore
  rclone copy "$remote" restore --include "$dump*"

  live=$(node -p 'new URL(process.env.DATABASE_URL).pathname.slice(1)')
  scratch="${live}_restore_verify"
  url_of() { node -p 'const u = new URL(process.env.DATABASE_URL); u.pathname = "/" + process.argv[1]; u.href' "$1"; }
  admin=$(url_of postgres)
  psql "$admin" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$scratch\"" -c "CREATE DATABASE \"$scratch\""
  node scripts/restore-verify.mjs --dump "restore/$dump" --scratch-url "$(url_of "$scratch")" \
    --tombstones /ledger/tombstones.jsonl

  [ -n "$promote" ] || { echo "Restored and verified in $scratch. $live was not touched."; exit 0; }
  # Renaming fails while anything is connected, so the app has to be stopped first. Nothing is dropped.
  kept="${live}_before_$(date -u +%Y%m%d%H%M%S)"
  psql "$admin" -v ON_ERROR_STOP=1 --single-transaction \
    -c "ALTER DATABASE \"$live\" RENAME TO \"$kept\"" -c "ALTER DATABASE \"$scratch\" RENAME TO \"$live\""
  echo "Promoted. The previous database is kept as $kept; drop it once the game is checked."
  ;;
*)
  echo "usage: backup | restore [dump-name] [--promote]" >&2
  exit 2
  ;;
esac
