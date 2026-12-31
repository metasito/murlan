#!/usr/bin/env bash
# First-time setup of the one VM (docs/operations/OPERATIONS.md). Run as root, safe to run again.
# Order matters: the provider firewall must already allow inbound TCP 22 and nothing else,
# so Coolify's sign-up page is never public. This script never closes SSH.
set -euo pipefail

die() { echo "setup-vm: $*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run as root"
grep -q '^ID=debian' /etc/os-release || die "this script is for Debian"
# Password logins are turned off below; without a key that would lock everyone out.
grep -qE '^(ssh-|ecdsa-|sk-)' /root/.ssh/authorized_keys 2>/dev/null ||
  die "no SSH public key in /root/.ssh/authorized_keys. Add yours, log in with it, then run again"

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl jq openssl openssh-server procps unattended-upgrades

cat > /etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF

# sshd keeps the first value it reads, hence 00-. Root keeps key login: Coolify manages
# this machine over SSH as root.
cat > /etc/ssh/sshd_config.d/00-murlan.conf <<'CONF'
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
CONF
sshd -t || { rm /etc/ssh/sshd_config.d/00-murlan.conf; die "sshd rejects the new config; removed it"; }
systemctl reload ssh

# Valkey's background save can fail without overcommit; cloudflared's QUIC wants larger UDP
# buffers (github.com/quic-go/quic-go/wiki/UDP-Buffer-Sizes). The monitoring ports bind the
# tailnet address, which Docker may want before Tailscale has set it: hence nonlocal_bind.
cat > /etc/sysctl.d/99-murlan.conf <<'CONF'
vm.overcommit_memory = 1
net.core.rmem_max = 7500000
net.core.wmem_max = 7500000
net.ipv4.ip_nonlocal_bind = 1
CONF
sysctl --system >/dev/null

command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh
tailscale ip -4 >/dev/null 2>&1 || tailscale up ${TS_AUTHKEY:+--auth-key="$TS_AUTHKEY"}
ts_ip=$(tailscale ip -4) || die "Tailscale is not connected"

[ -f /data/coolify/source/.env ] || curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash

cat <<MSG

Done. Now, in this order:
 1. From your own computer (on Tailscale):  ssh root@$ts_ip
 2. In the Tailscale admin console, disable key expiry for this machine.
 3. Open http://$ts_ip:8000 and create the admin account.
 4. Only after 1 worked: remove the TCP 22 rule from the provider firewall (no inbound rules left).
    The provider's web console is the way back in if Tailscale ever fails.
MSG
