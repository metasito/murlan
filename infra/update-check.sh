#!/usr/bin/env bash
# Hourly (infra/install-maintenance.sh): says whether the server waits for a person to reboot it or to install
# security updates. It only looks: deploy/alerts.yml mails from what it stamps.
set -euo pipefail
root=${MURLAN_ROOT:-}
stamp=$root/var/lib/murlan/metrics/murlan_updates.prom

reboot=0
[ ! -e "$root/run/reboot-required" ] || reboot=1
# A dry run. It fails the whole check when apt does, so a broken apt is not read as nothing waiting.
plan=$(apt-get -s dist-upgrade)
waiting=$(grep -ciE '^Inst .*security' <<<"$plan" || true)
printf 'murlan_reboot_required %s\nmurlan_security_updates_waiting %s\nmurlan_update_check_timestamp_seconds %s\n' \
  "$reboot" "$waiting" "$(date +%s)" >"$stamp.tmp"
mv "$stamp.tmp" "$stamp"
