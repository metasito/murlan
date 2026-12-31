#!/usr/bin/env bash
# Builds the backup image and schedules the hourly encrypted backup. Run as root from a checkout,
# after the Coolify resources exist. Safe to run again (also after a Postgres version change).
# --no-start installs without the timer and first backup: on a rebuilt server, whose empty database
# must not become the newest dump before the restore.
set -euo pipefail

start=1
case "${1:-}" in
'') ;;
--no-start) start= ;;
*) echo "usage: install-backups.sh [--no-start]" >&2; exit 2 ;;
esac

repo=$(cd "$(dirname "$0")/.." && pwd)
env_file=/etc/murlan/backup.env
install -d -m 700 /etc/murlan
install -d -m 755 /var/lib/murlan/metrics
if [ ! -f "$env_file" ]; then
  install -m 600 "$repo/infra/backup/backup.env.example" "$env_file"
  echo "Fill in $env_file, then run this again." >&2
  exit 1
fi
for name in DATABASE_URL BACKUP_ENCRYPTION_KEY BACKUP_BUCKET; do
  grep -q "^$name=." "$env_file" || { echo "$name is empty in $env_file" >&2; exit 1; }
done
if ! grep -q "^BACKUP_PING_URL=." "$env_file"; then
  # On exit, so that it is the last line and not lost above the build's.
  trap 'echo "WARNING: BACKUP_PING_URL is empty in $env_file: nobody is told when backups fail or stop." >&2' EXIT
fi

docker build -t murlan-backup \
  --build-arg POSTGRES_IMAGE="$(jq -r .postgresImage "$repo/deploy/runtime.json")" \
  -f "$repo/infra/backup/Dockerfile" "$repo"

# "coolify" is the Docker network Coolify puts its resources on.
cat > /usr/local/sbin/murlan-db <<'RUN'
#!/bin/sh
# murlan-db backup | list | restore [dump-name] [--promote] [--force]
ledger_file=/etc/murlan/tombstones.jsonl
[ -f "$ledger_file" ] && ledger="-v $ledger_file:/ledger/tombstones.jsonl:ro" || ledger=""
# shellcheck disable=SC2086
exec docker run --rm --network coolify --env-file /etc/murlan/backup.env -v /var/lib/murlan/metrics:/metrics $ledger murlan-backup "$@"
RUN
chmod 755 /usr/local/sbin/murlan-db

cat > /etc/systemd/system/murlan-backup.service <<'UNIT'
[Unit]
Description=Encrypted off-site database backup
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/murlan-db backup
UNIT
cat > /etc/systemd/system/murlan-backup.timer <<'UNIT'
[Unit]
Description=Hourly database backup
[Timer]
OnCalendar=hourly
RandomizedDelaySec=300
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
if [ -z "$start" ]; then
  echo "Installed, timer not started. After the restore, run this again without --no-start."
  exit 0
fi
systemctl enable --now murlan-backup.timer
systemctl start murlan-backup.service
echo "First backup taken and uploaded. Now prove it restores: murlan-db restore"
