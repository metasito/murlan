#!/usr/bin/env bash
# Weekly (infra/install-maintenance.sh): restores the newest backup into a throwaway Postgres and reads it
# back. The live database is never connected to: its container is only asked which image it runs.
set -euo pipefail
root=${MURLAN_ROOT:-} # set by the test only
name=murlan-restore-test
stamp=$root/var/lib/murlan/metrics/murlan_restore_test.prom
ledger=$(mktemp)
passed=0

clean() {
  docker rm -fv "$name-offsite" "$name" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
# Read by node-exporter, and 0 after a failure, which MurlanRestoreTestFailing takes for a test long overdue.
finish() {
  clean
  rm -f "$ledger"
  echo "murlan_restore_test_passed_timestamp_seconds $passed" >"$stamp.tmp" && mv "$stamp.tmp" "$stamp"
}
trap finish EXIT
die() { echo "restore test FAILED: $*" >&2; exit 1; }

live=$(docker ps -q --filter label=coolify.resourceName=murlan-postgres | head -n 1)
[ -n "$live" ] || die "murlan-postgres is not running"
image=$(docker inspect -f '{{.Image}}' "$live")
# Coolify dumps hourly. Five minutes old at least, so never one still being written.
dump=$(find "$root/data/coolify/backups/databases" -name 'pg-dump-murlan-*.dmp' -mmin +5 -mmin -1440 -printf '%T@ %p\n' | sort -n | tail -n 1 | cut -d' ' -f2-)
[ -n "$dump" ] || die "Coolify made no dump of murlan in the last day"

# A network of its own, where the live database has no name and no address.
clean
docker network create "$name" >/dev/null
password=$(openssl rand -hex 16)
docker run -d --name "$name" --network "$name" --memory 1g --cpus 1 \
  -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=murlan "$image" >/dev/null
# Over TCP: while the image is still setting itself up it answers on its socket only.
for _ in $(seq 60); do
  docker exec "$name" pg_isready -q -h 127.0.0.1 && break
  sleep 1
done

check() { # database, what it was restored from
  local users
  users=$(docker exec "$name" psql -U postgres -d "$1" -v ON_ERROR_STOP=1 -Atc 'SELECT count(*) FROM users')
  [ "$users" -gt 0 ] || die "$2 holds no accounts"
  echo "ok: $2 restores, with $users accounts"
}

docker exec -i "$name" pg_restore -U postgres -d murlan --no-owner --no-privileges --exit-on-error <"$dump"
check murlan "the dump on this server ($(basename "$dump"))"

if [ -x "$root/usr/local/sbin/murlan-db" ]; then
  # DATABASE_URL over the file's: the "live" database this restore works beside is the throwaway one.
  docker run --rm --name "$name-offsite" --network "$name" --env-file "$root/etc/murlan/backup.env" \
    -e DATABASE_URL="postgres://postgres:$password@$name/murlan" \
    -v "$ledger:/ledger/tombstones.jsonl:ro" murlan-backup restore
  check murlan_restore_verify "the newest dump off the server"
else
  echo "NOT TESTED: there is no off-server backup (OPERATIONS.md, step 12). The dump above is lost with this server." >&2
fi
passed=$(date +%s)
