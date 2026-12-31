#!/usr/bin/env bash
# Run on the server, as root, after the app and Postgres are up: writes the files the monitoring
# service reads, and (re)creates Grafana's read-only database login (grafana-role.sql, beside
# this file). Safe to run again. Nothing secret is printed.
set -euo pipefail
dir=/etc/murlan/monitoring
role_sql="$(dirname "$0")/grafana-role.sql"

container() { docker ps -q --filter "label=coolify.resourceName=$1" | head -1; }
app=$(container murlan)
postgres=$(container murlan-postgres)
[ -n "$app" ] && [ -n "$postgres" ] || { echo "murlan and murlan-postgres must be running" >&2; exit 1; }

install -d -m 700 "$dir"
# A container that mounts a file which does not exist yet makes a directory in its place.
for name in metrics-token resend-key db-password; do
  [ ! -d "$dir/$name" ] || { echo "$dir/$name is a directory: stop monitoring, remove it, run again" >&2; exit 1; }
done

# Written into the same file: a container mounts the file itself, so a new one would not reach it.
from_app() { # env-name file
  local value
  value=$(docker exec "$app" printenv "$1") || { echo "the app has no $1" >&2; exit 1; }
  [ -n "$value" ] || { echo "the app's $1 is empty" >&2; exit 1; }
  (umask 077 && printf '%s' "$value" >"$dir/$2")
  chown 65534:65534 "$dir/$2"
  chmod 400 "$dir/$2"
}
from_app METRICS_TOKEN metrics-token
from_app RESEND_API_KEY resend-key

[ -s "$dir/db-password" ] || (umask 077 && openssl rand -hex 32 | tr -d '\n' >"$dir/db-password")
chown 472:0 "$dir/db-password"
chmod 400 "$dir/db-password"
psql() { docker exec -i "$postgres" sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'; }
psql <"$role_sql"
# Through stdin, so the password is in no process list.
printf "ALTER ROLE grafana_ro PASSWORD '%s';\n" "$(cat "$dir/db-password")" | psql

echo "ok: metrics-token, resend-key, db-password, role grafana_ro"
