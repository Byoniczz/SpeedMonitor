#!/usr/bin/env bash
set -euo pipefail

# Run on Proxmox VE host to create a Debian 12 LXC container for SpeedMonitor
# Usage: bash proxmox-create-lxc.sh [CTID] [HOSTNAME] [STORAGE] [BRIDGE]

CTID="${1:-$(pvesh get /cluster/nextid)}"
CT_NAME="${2:-speedmonitor}"
STORAGE="${3:-local-lvm}"
BRIDGE="${4:-vmbr0}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

echo "==> Checking Debian 12 LXC template..."
pveam update >/dev/null
TEMPLATE=$(pveam available -section system | awk '/debian-12-standard/{print $2}' | sort -V | tail -n1)
if [[ -z "$TEMPLATE" ]]; then
  echo "Could not find debian-12-standard template."
  exit 1
fi

if ! pveam list local | grep -q "$TEMPLATE"; then
  pveam download local "$TEMPLATE"
fi

echo "==> Creating LXC $CTID ($CT_NAME)..."
pct create "$CTID" "local:vztmpl/$TEMPLATE" \
  --hostname "$CT_NAME" \
  --cores 2 \
  --memory 512 \
  --swap 256 \
  --rootfs "${STORAGE}:4" \
  --net0 "name=eth0,bridge=${BRIDGE},ip=dhcp" \
  --features nesting=1 \
  --unprivileged 1 \
  --onboot 1 \
  --start 1

echo "==> Waiting for network inside LXC..."
sleep 6

echo "==> Copying SpeedMonitor source into LXC $CTID..."
pct exec "$CTID" -- mkdir -p /tmp/speedmonitor-src
tar -C "$SRC_DIR" --exclude=node_modules --exclude=data --exclude=.git -cf - . | \
  pct exec "$CTID" -- tar -C /tmp/speedmonitor-src -xf -

echo "==> Running installer inside LXC $CTID..."
pct exec "$CTID" -- bash /tmp/speedmonitor-src/deploy/lxc/install.sh
pct exec "$CTID" -- rm -rf /tmp/speedmonitor-src

echo "==> Done! Container $CTID is ready."
