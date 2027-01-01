#!/usr/bin/env bash
# Two jobs the server then does by itself: an hourly check that mails when it needs a reboot or a security update,
# and a weekly test that the backups restore. It never reboots by itself: there is one server, so a person picks
# the time. Run as root, after the Coolify resources exist. Safe to run again.
# Docker and Coolify are never upgraded here: that stays a person's job (docs/operations/OPERATIONS.md).
set -euo pipefail
die() { echo "install-maintenance: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "run as root"
here=$(cd "$(dirname "$0")" && pwd)

# Without either, security fixes would not install themselves.
[ -x /etc/kernel/postinst.d/unattended-upgrades ] || die "unattended-upgrades is not installed: run setup-vm.sh"
apt-config dump | grep '^APT::Periodic::Unattended-Upgrade "1"' >/dev/null || die "automatic security updates are off: run setup-vm.sh"

# After 50unattended-upgrades, whose values it overrides.
cat > /etc/apt/apt.conf.d/52murlan-reboot <<'CONF'
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Package-Blacklist { "docker"; "containerd"; };
CONF
apt-config dump | grep '^Unattended-Upgrade::Automatic-Reboot "false"' >/dev/null || die "another file in /etc/apt/apt.conf.d turns the automatic reboot on"

install -d -m 755 /var/lib/murlan/metrics
install -m 755 "$here/backup/restore-test.sh" /usr/local/sbin/murlan-restore-test
# Retried, as a run just after a boot can find the database not up yet.
cat > /etc/systemd/system/murlan-restore-test.service <<'UNIT'
[Unit]
Description=Test that the newest database backup restores
After=docker.service
StartLimitIntervalSec=1d
StartLimitBurst=3
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/murlan-restore-test
TimeoutStartSec=30min
Restart=on-failure
RestartSec=10min
UNIT
cat > /etc/systemd/system/murlan-restore-test.timer <<'UNIT'
[Unit]
Description=Weekly database restore test
[Timer]
OnCalendar=Sun 01:20
Persistent=true
[Install]
WantedBy=timers.target
UNIT
install -m 755 "$here/update-check.sh" /usr/local/sbin/murlan-update-check
cat > /etc/systemd/system/murlan-update-check.service <<'UNIT'
[Unit]
Description=Check whether the server waits for a reboot or a security update
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/murlan-update-check
UNIT
cat > /etc/systemd/system/murlan-update-check.timer <<'UNIT'
[Unit]
Description=Hourly reboot and security update check
[Timer]
OnBootSec=5min
OnCalendar=hourly
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now murlan-restore-test.timer murlan-update-check.timer
/usr/local/sbin/murlan-update-check

echo "Installed. The server never reboots by itself. Testing the backup now:"
/usr/local/sbin/murlan-restore-test
