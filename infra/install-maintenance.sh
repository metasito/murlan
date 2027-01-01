#!/usr/bin/env bash
# Two jobs the server then does by itself: a reboot at a quiet hour when a security update needs one, and a
# weekly test that the backups restore. Run as root, after the Coolify resources exist. Safe to run again.
# Docker and Coolify are never upgraded here: that stays a person's job (docs/operations/OPERATIONS.md).
set -euo pipefail
die() { echo "install-maintenance: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "run as root"
here=$(cd "$(dirname "$0")" && pwd)

# Without either, no reboot would ever come and nothing would say so.
[ -x /etc/kernel/postinst.d/unattended-upgrades ] || die "unattended-upgrades is not installed: run setup-vm.sh"
apt-config dump | grep -q '^APT::Periodic::Unattended-Upgrade "1"' || die "automatic security updates are off: run setup-vm.sh"

# After 50unattended-upgrades, whose values it overrides. It reboots only when a package asked for it
# (/run/reboot-required; on Debian, a new kernel).
cat > /etc/apt/apt.conf.d/52murlan-reboot <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "03:30";
Unattended-Upgrade::Package-Blacklist { "docker"; "containerd"; };
CONF
apt-config dump | grep -q '^Unattended-Upgrade::Automatic-Reboot "true"' || die "another file in /etc/apt/apt.conf.d turns the reboot off"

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
systemctl daemon-reload
systemctl enable --now murlan-restore-test.timer

echo "Installed. Reboots, when an update needs one, at 03:30 $(date +%Z). Testing the backup now:"
/usr/local/sbin/murlan-restore-test
