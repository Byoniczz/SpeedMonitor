#!/usr/bin/env bash
set -euo pipefail

# SpeedMonitor LXC Installer (Debian 12/13 & Ubuntu 22.04/24.04)
# Usage: sudo bash deploy/lxc/install.sh

APP_DIR="/opt/speedmonitor"
DATA_DIR="/var/lib/speedmonitor"
ENV_FILE="/etc/speedmonitor/env"
SERVICE_USER="speedmonitor"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

if [[ $EUID -ne 0 ]]; then
  echo "Run as root (sudo bash $0)"
  exit 1
fi

echo "==> [1/6] Installing system & network utilities..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl gnupg ca-certificates lsb-release iputils-ping traceroute iperf3 dnsutils

echo "==> [2/6] Installing Official Ookla Speedtest CLI..."
# Remove unofficial Python speedtest-cli if present to prevent binary conflicts
if dpkg -l | grep -q "^ii\s*speedtest-cli"; then
  apt-get remove -y -qq speedtest-cli
fi

if ! command -v speedtest >/dev/null 2>&1 || ! speedtest --version 2>/dev/null | grep -qi "Ookla"; then
  curl -s https://packagecloud.io/install/repositories/ookla/speedtest-cli/script.deb.sh | bash
  apt-get install -y -qq speedtest
fi

# Accept Ookla license non-interactively for the service user later
echo "    Ookla version: $(speedtest --version | head -n1)"

echo "==> [3/6] Installing Node.js 22 LTS..."
NEED_NODE=0
if ! command -v node >/dev/null 2>&1; then
  NEED_NODE=1
else
  NODE_MAJOR=$(node -v | sed 's/v//' | cut -d. -f1)
  if [[ "$NODE_MAJOR" -lt 22 ]]; then
    NEED_NODE=1
  fi
fi

if [[ "$NEED_NODE" -eq 1 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -qq nodejs
fi
echo "    Node version: $(node -v)"

echo "==> [4/6] Setting up service user & directories..."
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
fi

mkdir -p "$APP_DIR" "$DATA_DIR" /etc/speedmonitor
chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"

if [[ ! -f "$ENV_FILE" ]]; then
  cat > "$ENV_FILE" <<EOF
PORT=3000
HOST=0.0.0.0
DATA_DIR=$DATA_DIR
# Set AUTH_PASSWORD to protect the dashboard with a password
AUTH_PASSWORD=
EOF
  chmod 640 "$ENV_FILE"
  chown root:"$SERVICE_USER" "$ENV_FILE"
fi

echo "==> [5/6] Copying application & building frontend..."
cp -a "$SRC_DIR/package.json" "$SRC_DIR/package-lock.json" "$SRC_DIR/index.html" "$SRC_DIR/tsconfig.json" "$SRC_DIR/vite.config.ts" "$APP_DIR/" 2>/dev/null || true
rm -rf "$APP_DIR/server" "$APP_DIR/src" "$APP_DIR/public" "$APP_DIR/dist"
cp -a "$SRC_DIR/server" "$SRC_DIR/src" "$SRC_DIR/public" "$APP_DIR/"
if [[ -d "$SRC_DIR/dist" ]]; then
  cp -a "$SRC_DIR/dist" "$APP_DIR/"
fi

cd "$APP_DIR"
npm install --no-audit --no-fund
npm run build
npm prune --omit=dev
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"

# Pre-accept Ookla GDPR/license for service user
su -s /bin/sh "$SERVICE_USER" -c "speedtest --accept-license --accept-gdpr --version" >/dev/null 2>&1 || true

echo "==> [6/6] Installing & starting systemd service..."
cp "$SRC_DIR/deploy/lxc/speedmonitor.service" /etc/systemd/system/speedmonitor.service
systemctl daemon-reload
systemctl enable --now speedmonitor.service

IP_ADDR=$(hostname -I | awk '{print $1}')
echo ""
echo "=========================================================="
echo " SpeedMonitor installed and running!"
echo " URL: http://${IP_ADDR:-localhost}:3000"
echo " Config: $ENV_FILE"
echo " Data:   $DATA_DIR/speedmonitor.db"
echo " Logs:   journalctl -u speedmonitor -f"
echo "=========================================================="
